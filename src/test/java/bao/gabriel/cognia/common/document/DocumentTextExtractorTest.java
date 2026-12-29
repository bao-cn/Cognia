package bao.gabriel.cognia.common.document;

import bao.gabriel.cognia.common.ocr.OcrService;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.poi.util.Units;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DocumentTextExtractorTest {
    private final OcrService ocr = mock(OcrService.class);
    private final DocumentTextExtractor extractor = new DocumentTextExtractor(ocr);
    private final BufferedImage raster = new BufferedImage(32, 32, BufferedImage.TYPE_INT_RGB);

    private byte[] mixedPdf() throws Exception {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            for (int i = 1; i <= 4; i++) {
                PDPage page = new PDPage(new PDRectangle(180, 180));
                pdf.addPage(page);
                if (i == 2) continue;
                try (var content = new PDPageContentStream(pdf, page)) {
                    if (i != 3) {
                        content.beginText();
                        content.setFont(PDType1Font.HELVETICA, 8);
                        content.newLineAtOffset(10, 140);
                        content.showText("Long native text on page " + i);
                        content.endText();
                    }
                    if (i > 2) content.drawImage(LosslessFactory.createFromImage(pdf, raster), 10, 10);
                }
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }

    @Test
    void preservesPhysicalPagesAndCaptionsImagesEvenOnTextRichPages() throws Exception {
        when(ocr.localText(any())).thenReturn("扫描文字", "");
        var pages = extractor.pages("test.pdf", mixedPdf(), (data, mime) -> {
            assertEquals("image/png", mime);
            return "流程图";
        });
        assertEquals(3, pages.size());
        assertEquals("Long native text on page 1", pages.getFirst().text());
        assertEquals(new DocumentTextExtractor.Page(3, "扫描文字\n\n流程图"), pages.get(1));
        assertEquals(new DocumentTextExtractor.Page(4, "Long native text on page 4\n\n流程图"), pages.getLast());
        verify(ocr, times(2)).localText(any());
    }

    @Test
    void visualIndexAndOriginalReadUseMatchingPdfPagesWithoutRepeatingOcr() throws Exception {
        var pdf = mixedPdf();
        var pages = new java.util.LinkedHashMap<Integer, byte[]>();
        extractor.visitImages("report.pdf", pdf, 0, (page, data, mime) -> pages.put(page, data));
        assertEquals(java.util.List.of(3, 4), java.util.List.copyOf(pages.keySet()));
        var selected = new java.util.ArrayList<byte[]>();
        extractor.visitImages("report.pdf", pdf, 4, (page, data, mime) -> selected.add(data));
        assertEquals(1, selected.size());
        assertArrayEquals(pages.get(4), selected.getFirst());
        verifyNoInteractions(ocr);
    }

    @Test
    void scannedPageCanUseOcrWithoutCaptionAndFailureDoesNotEraseOtherPages() throws Exception {
        when(ocr.ocrImage(any(), eq("image/png"))).thenReturn("扫描页");
        when(ocr.localText(any())).thenThrow(new IllegalStateException());
        String text = extractor.extract("a.pdf", mixedPdf());
        assertTrue(text.contains("扫描页"));
        assertTrue(text.contains("Long native text on page 4"));
        verify(ocr).ocrImage(any(), anyString());
    }

    private byte[] png() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(raster, "png", out);
        return out.toByteArray();
    }

    @Test
    void extractsInlineDocxImagesAndTablesInDocumentOrder() throws Exception {
        try (var doc = new XWPFDocument(); var out = new ByteArrayOutputStream()) {
            doc.createParagraph().createRun().setText("开始");
            var row = doc.createTable(1, 2).getRow(0);
            row.getCell(0).setText("编号");
            row.getCell(1).setText("数量");
            var run = doc.createParagraph().createRun();
            run.addPicture(new ByteArrayInputStream(png()), XWPFDocument.PICTURE_TYPE_PNG, "test.png",
                    Units.toEMU(32), Units.toEMU(32));
            doc.createParagraph().createRun().setText("结束");
            doc.write(out);
            String text = extractor.pages("a.docx", out.toByteArray(), (bytes, mime) -> "说明 " + mime).getFirst().text();
            assertEquals("开始 编号 数量 说明 image/png 结束", text.strip().replaceAll("\\s+", " "));
            assertTrue(text.contains("编号\t数量"));
        }
    }

    @Test
    void retainsNativeWordFractionsAndSurroundingText() throws Exception {
        try (var doc = new XWPFDocument(); var out = new ByteArrayOutputStream()) {
            var paragraph = doc.createParagraph();
            paragraph.getCTP().set(org.openxmlformats.schemas.wordprocessingml.x2006.main.CTP.Factory.parse("""
                    <xml-fragment xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                                  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
                      <w:r><w:t>比例</w:t></w:r>
                      <m:oMath><m:f>
                        <m:num><m:r><m:t>a</m:t></m:r></m:num>
                        <m:den><m:r><m:t>b</m:t></m:r></m:den>
                      </m:f></m:oMath>
                      <w:r><w:t>。</w:t></w:r>
                    </xml-fragment>
                    """));
            doc.write(out);
            assertEquals("比例\\(\\frac{a}{b}\\)。", extractor.extract("math.docx", out.toByteArray()).strip());
        }
    }

    @Test
    void extractsPptxAndXlsxImagesAndTables() throws Exception {
        try (var slides = new XMLSlideShow(); var out = new ByteArrayOutputStream()) {
            var slide = slides.createSlide();
            slide.createTable(1, 2).getCell(0, 0).setText("数据");
            slide.createPicture(slides.addPicture(png(), org.apache.poi.sl.usermodel.PictureData.PictureType.PNG));
            slides.write(out);
            String text = extractor.pages("a.pptx", out.toByteArray(), (data, mime) -> "配图").getFirst().text();
            assertTrue(text.contains("数据") && text.contains("配图"));
        }
        try (var book = new XSSFWorkbook(); var out = new ByteArrayOutputStream()) {
            var sheet = book.createSheet();
            var row = sheet.createRow(0);
            row.createCell(0).setCellValue("单价");
            row.createCell(2).setCellFormula("SUM(A2:A6)");
            sheet.createDrawingPatriarch().createPicture(book.getCreationHelper().createClientAnchor(),
                    book.addPicture(png(), XSSFWorkbook.PICTURE_TYPE_PNG));
            book.write(out);
            String text = extractor.pages("a.xlsx", out.toByteArray(), (data, mime) -> "配图").getFirst().text();
            assertTrue(text.contains("单价\t\tSUM(A2:A6)") && text.contains("配图"));
        }
    }

    @Test
    void fallsBackToLocalOcrIfCaptionFailsAndNeverIndexesInlineBase64() throws Exception {
        when(ocr.localText(any())).thenReturn("可读原文");
        String md = "图示 ![图](data:image/png;base64," + Base64.getEncoder().encodeToString(png()) + ")";
        String text = extractor.pages("a.md", md.getBytes(), (bytes, mime) -> {
            throw new IllegalStateException();
        }).getFirst().text();
        assertEquals("图示 可读原文", text.strip().replaceAll("\\s+", " "));
        verify(ocr, never()).ocrImage(any(), any());
    }
}
