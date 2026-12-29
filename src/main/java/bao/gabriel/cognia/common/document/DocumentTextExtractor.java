package bao.gabriel.cognia.common.document;

import bao.gabriel.cognia.common.ocr.OcrService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xslf.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFPicture;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xwpf.usermodel.*;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.function.BiFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Component
@RequiredArgsConstructor
public class DocumentTextExtractor {
    private static final Pattern INLINE_IMAGE = Pattern.compile(
            "(?i)(?:!\\[[^\\]\\n]*]\\(|<img\\b[^>]*?\\bsrc\\s*=\\s*['\"])data:(image/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=]++)(?:\\)|['\"][^>]*>)");
    private final OcrService ocrService;

    public record Page(int number, String text) {}

    @FunctionalInterface
    public interface ImageVisitor {
        void accept(int page, byte[] data, String mime);
    }

    /** Stream embedded images in stable source order without invoking OCR or captioning a second time. */
    public void visitImages(String filename, byte[] bytes, int targetPage, ImageVisitor visitor) {
        parse(filename, bytes, new Images(null, null, visitor, targetPage));
    }

    /** Chat attachments do not opt in to knowledge-base image captioning. */
    public String extract(String filename, byte[] bytes) {
        return pages(filename, bytes, null).stream().map(Page::text).collect(Collectors.joining("\n\n"));
    }

    public String image(byte[] bytes, BiFunction<byte[], String, String> caption) {
        return new Images(ocrService, caption, null, 0).read(1, bytes, null, false);
    }

    public List<Page> pages(String filename, byte[] bytes, BiFunction<byte[], String, String> caption) {
        return parse(filename, bytes, new Images(ocrService, caption, null, 0));
    }

    private List<Page> parse(String filename, byte[] bytes, Images images) {
        String name = filename == null ? "" : filename.toLowerCase(Locale.ROOT);
        try (var input = new ByteArrayInputStream(bytes)) {
            if (name.endsWith(".pdf")) return PdfPages.extract(bytes, images);
            if (name.endsWith(".docx")) return List.of(new Page(1, docx(input, images)));
            if (name.endsWith(".xlsx")) return xlsx(input, images);
            if (name.endsWith(".pptx")) return pptx(input, images);
            if (name.endsWith(".txt") || name.endsWith(".csv") || name.endsWith(".json")) {
                return List.of(new Page(1, new String(bytes, StandardCharsets.UTF_8)));
            }
            if (name.endsWith(".md") || name.endsWith(".markdown") || name.endsWith(".html") || name.endsWith(".htm")) {
                String text = INLINE_IMAGE.matcher(new String(bytes, StandardCharsets.UTF_8)).replaceAll(match -> {
                    byte[] data;
                    try {
                        data = Base64.getDecoder().decode(match.group(2));
                    } catch (IllegalArgumentException ex) {
                        return "";
                    }
                    String description = images.read(1, data, match.group(1), false);
                    return Matcher.quoteReplacement("\n\n" + description + "\n\n");
                });
                if (name.endsWith(".html") || name.endsWith(".htm")) {
                    text = text.replaceAll("(?i)<h[1-6]\\b[^>]*>", "\n\n# ")
                            .replaceAll("(?i)</t[dh]>\\s*<t[dh]\\b[^>]*>", "\t")
                            .replaceAll("(?i)</tr>", "\n")
                            .replaceAll("(?i)</(?:p|div|table|h[1-6])>|<br\\s*/?>", "\n\n")
                            .replaceAll("<[^>]+>", " ");
                }
                return List.of(new Page(1, text));
            }
            throw new IllegalStateException("暂不支持该文件类型的自动解析");
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("文档解析失败：" + ex.getMessage(), ex);
        }
    }

    record Images(OcrService ocr, BiFunction<byte[], String, String> caption, ImageVisitor visitor, int targetPage) {
        String read(int page, byte[] bytes, String mime, boolean scannedPage) {
            if (visitor != null) {
                if (targetPage == 0 || targetPage == page) visitor.accept(page, bytes, mime);
                return "";
            }
            // Only scanned pages retain the pre-existing remote OCR fallback.
            // The configured caption prompt already asks for visible text.
            String text = "";
            try {
                text = scannedPage && caption == null ? ocr.ocrImage(bytes, mime) : ocr.localText(bytes);
            } catch (RuntimeException ex) {
                log.warn("Image OCR unavailable ({})", ex.getClass().getSimpleName());
            }
            String description = "";
            if (caption != null) {
                try {
                    description = caption.apply(bytes, mime);
                } catch (RuntimeException ex) {
                    log.warn("Image caption unavailable ({}), retaining OCR and native text", ex.getClass().getSimpleName());
                }
            }
            return merge(text, description);
        }

        static String merge(String first, String second) {
            if (first == null || first.isBlank()) return second == null ? "" : second.strip();
            if (second == null || second.isBlank() || first.contains(second.strip())) return first.strip();
            if (second.contains(first.strip())) return second.strip();
            return first.strip() + "\n\n" + second.strip();
        }
    }

    private String docx(ByteArrayInputStream input, Images images) throws Exception {
        StringBuilder text = new StringBuilder();
        try (var document = new XWPFDocument(input)) {
            for (var element : document.getBodyElements()) {
                if (element instanceof XWPFParagraph paragraph) {
                    if (paragraph.getStyle() != null && paragraph.getStyle().matches("(?i)(heading|标题)\\s*[1-6]")) {
                        text.append("# ");
                    }
                    text.append(paragraph(paragraph, images)).append("\n\n");
                } else if (element instanceof XWPFTable table) {
                    for (var row : table.getRows()) {
                        text.append(row.getTableCells().stream()
                                .map(cell -> cell.getParagraphs().stream().map(p -> paragraph(p, images))
                                        .collect(Collectors.joining(" ")))
                                .map(DocumentTextExtractor::cell).collect(Collectors.joining("\t"))).append('\n');
                    }
                    text.append('\n');
                }
            }
        }
        return text.toString();
    }

    private String paragraph(XWPFParagraph paragraph, Images images) {
        StringBuilder text = new StringBuilder(WordMath.text(paragraph));
        for (var run : paragraph.getRuns()) {
            for (var picture : run.getEmbeddedPictures()) {
                var data = picture.getPictureData();
                if (data != null) text.append("\n\n").append(images.read(1, data.getData(),
                        data.getPackagePart().getContentType(), false));
            }
        }
        return text.toString();
    }

    private static String cell(String value) {
        return value.replace('\n', ' ').replace('\r', ' ').replace('\t', ' ');
    }

    private List<Page> xlsx(ByteArrayInputStream input, Images images) throws Exception {
        List<Page> pages = new ArrayList<>();
        try (var workbook = WorkbookFactory.create(input)) {
            for (var sheet : workbook) {
                StringBuilder text = new StringBuilder();
                for (Row row : sheet) {
                    for (int i = 0; i < row.getLastCellNum(); i++) {
                        if (i > 0) text.append('\t');
                        if (row.getCell(i) != null) text.append(cell(row.getCell(i).toString()));
                    }
                    text.append('\n');
                }
                if (sheet instanceof XSSFSheet xssf && xssf.getDrawingPatriarch() != null) {
                    for (var shape : xssf.getDrawingPatriarch().getShapes()) {
                        if (shape instanceof XSSFPicture picture) {
                            var data = picture.getPictureData();
                            text.append("\n\n").append(images.read(pages.size() + 1, data.getData(), data.getMimeType(), false));
                        }
                    }
                }
                if (!text.toString().isBlank()) text.insert(0, "# " + sheet.getSheetName() + "\n\n");
                pages.add(new Page(pages.size() + 1, text.toString()));
            }
        }
        return pages;
    }

    private List<Page> pptx(ByteArrayInputStream input, Images images) throws Exception {
        List<Page> pages = new ArrayList<>();
        try (var slides = new XMLSlideShow(input)) {
            for (var slide : slides.getSlides()) {
                StringBuilder text = new StringBuilder();
                shapes(slide.getShapes(), text, images, pages.size() + 1);
                pages.add(new Page(pages.size() + 1, text.toString()));
            }
        }
        return pages;
    }

    private void shapes(List<XSLFShape> shapes, StringBuilder text, Images images, int page) {
        for (var shape : shapes) {
            if (shape instanceof XSLFTextShape box) {
                text.append(box.getText()).append("\n\n");
            } else if (shape instanceof XSLFTable table) {
                for (var row : table.getRows()) {
                    text.append(row.getCells().stream().map(c -> cell(c.getText()))
                            .collect(Collectors.joining("\t"))).append('\n');
                }
                text.append('\n');
            } else if (shape instanceof XSLFPictureShape picture) {
                var data = picture.getPictureData();
                if (data != null) text.append(images.read(page, data.getData(), data.getContentType(), false)).append("\n\n");
            } else if (shape instanceof XSLFGroupShape group) {
                shapes(group.getShapes(), text, images, page);
            }
        }
    }
}
