package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.rag.ingestion.IngestionJob;

public interface DocumentIngestionService {
    void ingest(Long documentId);
    void parse(IngestionJob job);
    void embed(IngestionJob job);
}
