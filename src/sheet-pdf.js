import {invoke, isTauri} from '@tauri-apps/api/core';
import {tick} from 'svelte';

let exporting = false;

// WebView2 uses its printer paper size independently of CSS pagination.
function sheetPaper() {
  const name = getComputedStyle(document.body).page;
  let defaultSize = 'A4 landscape';
  for (const sheet of document.styleSheets) {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
    for (const rule of sheet.cssRules) {
      if (rule.type !== CSSRule.PAGE_RULE) continue;
      const size = rule.style.getPropertyValue('size');
      if (size && rule.selectorText === name) return size;
      if (size && !rule.selectorText) defaultSize = size;
    }
  }
  return defaultSize;
}

export async function exportSheetPdf(name) {
  if (!isTauri() || !/Windows/i.test(navigator.userAgent)) {
    window.print();
    return;
  }
  if (exporting) return;
  exporting = true;
  try {
    window.dispatchEvent(new Event('beforeprint'));
    await tick();
    await document.fonts.ready;
    const bytes = await invoke('export_sheet_pdf',{paper:sheetPaper()});
    const blob = new Blob([bytes],{type:'application/pdf'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'-') + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    window.dispatchEvent(new CustomEvent('oss-pdf-error',{detail:String(error)}));
  } finally {
    exporting = false;
    window.dispatchEvent(new Event('afterprint'));
  }
}
