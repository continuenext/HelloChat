<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <svg class="app-icon" aria-hidden="true">
    <use :href="`#i-${name}`" />
  </svg>
</template>
