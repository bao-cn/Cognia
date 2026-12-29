package bao.gabriel.cognia.common.document;

import lombok.extern.slf4j.Slf4j;
import org.apache.pdfbox.contentstream.operator.Operator;
import org.apache.pdfbox.cos.COSBase;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;

import javax.imageio.ImageIO;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;

import static bao.gabriel.cognia.common.document.DocumentTextExtractor.*;

/** One text pass. Render the visible page (including vector annotations and context)
 * instead of sending raw PDF resources, which may contain cropped or unused images. */
@Slf4j
final class PdfPages extends PDFTextStripper {
    private final Images images;
    private final PDFRenderer renderer;
    private final List<Page> pages = new ArrayList<>();
    private boolean hasImage;

    private PdfPages(PDDocument document, Images images) throws IOException {
        this.images = images;
        renderer = new PDFRenderer(document);
        renderer.setSubsamplingAllowed(true);
        setSortByPosition(true);
        setParagraphEnd("\n\n");
    }

    static List<Page> extract(byte[] bytes, Images images) throws IOException {
        try (PDDocument document = PDDocument.load(bytes)) {
            PdfPages stripper = new PdfPages(document, images);
            stripper.writeText(document, new StringWriter());
            return stripper.pages;
        }
    }

    @Override
    protected void processOperator(Operator operator, List<COSBase> operands) throws IOException {
        if ("BI".equals(operator.getName()) || ("Do".equals(operator.getName()) && !operands.isEmpty()
                && operands.getFirst() instanceof COSName name && getResources() != null
                && getResources().isImageXObject(name))) {
            hasImage = true;
        }
        super.processOperator(operator, operands);
    }

    @Override
    public void processPage(PDPage page) throws IOException {
        int number = getCurrentPageNo();
        if (images.targetPage() > 0 && number != images.targetPage()) return;
        hasImage = false;
        StringWriter writer = new StringWriter();
        output = writer;
        try {
            super.processPage(page);
        } catch (IOException | RuntimeException ex) {
            log.warn("PDF page {} text extraction failed, trying render", number);
            hasImage = true;
        }
        String nativeText = writer.toString().strip();
        boolean sparse = nativeText.length() < 20;
        if (hasImage || sparse) {
            try {
                var box = page.getCropBox();
                float longest = Math.max(box.getWidth(), box.getHeight());
                float scale = Math.min(180f / 72, 3200f / longest);
                var image = renderer.renderImage(number - 1, scale);
                var png = new ByteArrayOutputStream();
                ImageIO.write(image, "png", png);
                String visual = images.read(number, png.toByteArray(), "image/png", sparse);
                if (images.visitor() == null && visual.isBlank() && nativeText.isBlank()) log.warn("No text recovered from PDF page {}", number);
                nativeText = Images.merge(nativeText, visual);
            } catch (IOException | RuntimeException ex) {
                if (images.visitor() != null) throw ex;
                log.warn("Cannot render PDF page {} ({}), retaining native text", number, ex.getClass().getSimpleName());
            }
        }
        pages.add(new Page(number, nativeText));
    }
}
