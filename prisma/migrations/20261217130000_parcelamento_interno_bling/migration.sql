ALTER TABLE "QuadroCartao"
  ADD COLUMN "contaBlingParcelamentoInterno" TEXT,
  ADD COLUMN "quitacaoInternaSincronizadaEm" TIMESTAMP(3);
CREATE UNIQUE INDEX "QuadroCartao_contaBlingParcelamentoInterno_key"
  ON "QuadroCartao"("contaBlingParcelamentoInterno");
