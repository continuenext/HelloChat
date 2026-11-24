package com.hellochat.ai.application;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 知识库文档文本提取。P1 支持 PDF / DOCX / Markdown / TXT。
 */
@Component
public class KbDocumentParser {

    private final int maxPdfPages;
    private final int maxChars;

    public KbDocumentParser(@Value("${app.ai.kb.max-pdf-pages:300}") int maxPdfPages,
                            @Value("${app.ai.kb.max-extracted-chars:2000000}") int maxChars) {
        this.maxPdfPages = maxPdfPages;
        this.maxChars = maxChars;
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
            for (int page = 1; page <= document.getNumberOfPages(); page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                String text = stripper.getText(document);
                if (text != null && !text.isBlank()) {
                    sections.add(new RagService.KbSection(null, page, text));
                }
            }
            return sections;
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "PDF 解析失败：" + ex.getMessage());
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
