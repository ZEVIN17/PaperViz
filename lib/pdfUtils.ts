import { PDFDocument, rgb, degrees } from 'pdf-lib';


/**
 * Adds a watermark to each page of a PDF document.
 * @param pdfArrayBuffer The original PDF file as an ArrayBuffer.
 * @param watermarkText The text to use for the watermark.
 * @returns A Promise that resolves to the modified PDF as a Uint8Array.
 */
export async function addWatermarkToPdf(pdfArrayBuffer: ArrayBuffer, watermarkText: string = 'PaperViz'): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(pdfArrayBuffer);
    const pages = pdfDoc.getPages();

    // Embed the standard Helvetica font
    // const helveticaFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // If using Chinese characters, we might need a custom font. 
    // However, for "PaperViz" (English), standard fonts are safer and easier.
    // If the requirement implies potential Chinese watermarks, we'd need to fetch a font file.
    // Given the request said "PaperViz", let's stick to standard fonts for now to avoid large assets.
    // But wait, pdf-lib standard fonts don't support Chinese. 
    // The user said "PaperViz" watermark, which is English.

    for (const page of pages) {
        const { width, height } = page.getSize();

        // Draw the watermark
        // We'll draw it diagonally across the center
        page.drawText(watermarkText, {
            x: width / 2 - 150, // Approximate centering
            y: height / 2,
            size: 80,
            // font: helveticaFont, 
            color: rgb(0.8, 0.8, 0.8), // Light gray
            opacity: 0.3,
            rotate: degrees(45),
        });

        // Add a second one for better coverage?
        // Let's stick to one big one for now as per "notes download logic" reference.
    }

    const pdfBytes = await pdfDoc.save();
    return pdfBytes;
}
