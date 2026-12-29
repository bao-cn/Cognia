package bao.gabriel.cognia.common.ocr;

public interface OcrService {
    /** Local OCR only. Does not transmit image data to a provider. */
    String localText(byte[] imageBytes);

    /** Local OCR with the existing vision OCR fallback for scanned PDF pages. */
    String ocrImage(byte[] imageBytes, String mimeType);
}
