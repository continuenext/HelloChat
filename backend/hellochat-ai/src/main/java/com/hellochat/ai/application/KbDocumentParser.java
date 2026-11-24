package com.hellochat.ai.application;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 知识库文档文本提取：PDF / DOCX / Markdown / TXT；扫描版 PDF 逐页 OCR。
 */
@Component
public class KbDocumentParser {

    private final int maxPdfPages;
    private final int maxChars;
    private final int ocrMaxPages;
    private final int ocrDpi;
    private final int ocrMinPageChars;
    private final PdfOcrService ocrService;

    public KbDocumentParser(@Value("${app.ai.kb.max-pdf-pages:300}") int maxPdfPages,
                            @Value("${app.ai.kb.max-extracted-chars:2000000}") int maxChars,
                            @Value("${app.ai.ocr.max-pages:20}") int ocrMaxPages,
                            @Value("${app.ai.ocr.dpi:150}") int ocrDpi,
                            @Value("${app.ai.ocr.min-page-chars:30}") int ocrMinPageChars,
                            PdfOcrService ocrService) {
        this.maxPdfPages = maxPdfPages;
        this.maxChars = maxChars;
        this.ocrMaxPages = Math.max(1, ocrMaxPages);
        this.ocrDpi = Math.min(300, Math.max(96, ocrDpi));
        this.ocrMinPageChars = Math.max(0, ocrMinPageChars);
        this.ocrService = ocrService;
    }

    public List<RagService.KbSection> parse(byte[] bytes, String sourceType) {
        if (bytes == null || bytes.length == 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文档内容为空");
        }
        List<RagService.KbSection> sections = switch (sourceType.toUpperCase()) {
            case "PDF" -> parsePdf(bytes);
            case "DOCX" -> parseDocx(bytes);
            case "MD" -> parseMarkdown(bytes);
            case "TXT" -> List.of(new RagService.KbSection(null, null, decode(bytes)));
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的文档类型");
        };
        int total = sections.stream().mapToInt(section -> section.text().length()).sum();
        if (total > maxChars) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文档文本过长，请拆分后上传");
        }
        if (sections.stream().allMatch(section -> section.text().isBlank())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "未能从文档中提取到文本");
        }
        return sections;
    }

    private List<RagService.KbSection> parsePdf(byte[] bytes) {
        try (PDDocument document = Loader.loadPDF(bytes)) {
            if (document.getNumberOfPages() > maxPdfPages) {
                throw new BizException(ErrorCode.BAD_REQUEST, "PDF 页数超过限制");
            }
            List<RagService.KbSection> sections = new ArrayList<>();
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            PDFRenderer renderer = new PDFRenderer(document);
            int ocrPages = 0;
            int scannedPages = 0;
            int skippedScannedPages = 0;
            for (int page = 1; page <= document.getNumberOfPages(); page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                String text = stripper.getText(document);
                String extracted = text == null ? "" : text.strip();
                if (extracted.length() < ocrMinPageChars) {
                    scannedPages += 1;
                    if (ocrService.isAvailable() && ocrPages < ocrMaxPages) {
                        ocrPages += 1;
                        String recognized = recognizePage(renderer, page);
                        if (recognized != null && !recognized.isBlank()) {
                            extracted = extracted.isBlank()
                                    ? recognized.strip()
                                    : extracted + "\n" + recognized.strip();
                        }
                    } else if (ocrService.isAvailable()) {
                        skippedScannedPages += 1;
                    }
                }
                if (!extracted.isBlank()) {
                    sections.add(new RagService.KbSection(null, page, extracted));
                }
            }
            if (skippedScannedPages > 0) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "扫描页数超过 OCR 处理上限 " + ocrMaxPages + " 页，请拆分 PDF 后上传");
            }
            if (sections.isEmpty() && scannedPages > 0) {
                String hint = ocrService.isAvailable()
                        ? "疑似扫描版 PDF，OCR 未识别到文字"
                        : "疑似扫描版 PDF，请先配置 AI_OCR_API_KEY 启用 OCR";
                throw new BizException(ErrorCode.BAD_REQUEST, hint);
            }
            return sections;
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "PDF 解析失败：" + ex.getMessage());
        }
    }

    private String recognizePage(PDFRenderer renderer, int page) {
        try {
            BufferedImage image = renderer.renderImageWithDPI(page - 1, ocrDpi, ImageType.RGB);
            return ocrService.recognize(image);
        } catch (Exception ex) {
            return null;
        }
    }

    private List<RagService.KbSection> parseDocx(byte[] bytes) {
        try (XWPFDocument document = new XWPFDocument(new ByteArrayInputStream(bytes));
             XWPFWordExtractor extractor = new XWPFWordExtractor(document)) {
            String text = extractor.getText();
            return text == null || text.isBlank()
                    ? List.of()
                    : List.of(new RagService.KbSection(null, null, text));
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "Word 解析失败：" + ex.getMessage());
        }
    }

    private List<RagService.KbSection> parseMarkdown(byte[] bytes) {
        String text = decode(bytes);
        List<RagService.KbSection> sections = new ArrayList<>();
        String currentTitle = null;
        StringBuilder current = new StringBuilder();
        for (String line : text.split("\\R", -1)) {
            if (line.matches("^#{1,3}\\s+.*")) {
                if (!current.isEmpty()) {
                    sections.add(new RagService.KbSection(currentTitle, null, current.toString()));
                    current = new StringBuilder();
                }
                currentTitle = line.replaceFirst("^#{1,3}\\s+", "").trim();
            }
            current.append(line).append('\n');
        }
        if (!current.isEmpty()) {
            sections.add(new RagService.KbSection(currentTitle, null, current.toString()));
        }
        return sections;
    }

    private String decode(byte[] bytes) {
        String text = new String(bytes, StandardCharsets.UTF_8);
        if (!text.isEmpty() && text.charAt(0) == '﻿') {
            text = text.substring(1);
        }
        return text;
    }
}
