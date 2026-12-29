import {
  StatementFileError,
  unicreditStatementToXml,
  type PdfTextItem,
} from '@/features/transactions/lib/unicredit-statement';

const readPdfText = async (data: Uint8Array): Promise<PdfTextItem[][]> => {
  // Loaded only when somebody picks a PDF; the library is large.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  const loading = pdfjs.getDocument({ data });

  try {
    const document = await loading.promise;
    const pages: PdfTextItem[][] = [];

    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();

      pages.push(
        content.items.flatMap((item) => {
          if (!('str' in item)) return [];
          const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
          return [{ text: item.str, x: Number(x), y: Number(y) }];
        }),
      );
    }

    return pages;
  } finally {
    await loading.destroy();
  }
};

/**
 * The statement as XML. The format is read from the content: UniCredit's e-banking saves its PDF
 * statements without a file extension.
 */
export const readStatementFile = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (new TextDecoder('latin1').decode(bytes.subarray(0, 5)) !== '%PDF-') {
    const text = await file.text();
    if (/^\uFEFF?\s*</.test(text)) return text;
    throw new StatementFileError('Izaberite XML izvod ili PDF izvod UniCredit banke.');
  }

  let pages: PdfTextItem[][];
  try {
    pages = await readPdfText(bytes);
  } catch {
    throw new StatementFileError('PDF fajl ne može da se otvori. Preuzmite izvod ponovo iz banke.');
  }

  return unicreditStatementToXml(pages);
};
