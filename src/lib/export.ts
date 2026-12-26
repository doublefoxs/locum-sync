export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(filename: string, csv: string) {
  downloadBlob(filename, new Blob([csv], { type: "text/csv;charset=utf-8" }));
}

export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: Array<Array<unknown>>): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function openPrintWindow(title: string, bodyHtml: string) {
  const win = window.open("", "_blank");
  if (!win) throw new Error("Popup blocked. Allow popups to export PDF.");
  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; color: #171A2C; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    p.meta { margin: 0 0 16px; color: #47515B; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 11px; }
    th, td { border: 1px solid #C9CEDA; padding: 6px; vertical-align: top; word-wrap: break-word; }
    th { background: #202960; color: #fff; }
    th.date, td.date { width: 92px; font-weight: 700; background: #F6F6FA; }
    .legend { display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 12px; font-size: 11px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 12px; height: 12px; border-radius: 3px; border: 1px solid #999; display: inline-block; }
    @media print {
      body { margin: 10mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      @page { size: landscape; margin: 10mm; }
    }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`);
  win.document.close();
  win.focus();
  // Give the browser a moment to lay out before printing.
  setTimeout(() => {
    win.print();
  }, 250);
}
