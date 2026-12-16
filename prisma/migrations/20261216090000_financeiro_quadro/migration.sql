ALTER TABLE "QuadroCartao" ADD COLUMN "financeiroConsultadoEm" TIMESTAMP(3);
CREATE TABLE "QuadroParcela" (
  "id" UUID NOT NULL PRIMARY KEY,
  "cartaoId" UUID NOT NULL REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "ordem" INTEGER NOT NULL,
  "vencimento" VARCHAR(10) NOT NULL,
  "centavos" INTEGER NOT NULL CHECK ("centavos" > 0),
  "formaBling" TEXT,
  "baixa" TEXT,
  "pagoEm" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "QuadroParcela_cartaoId_ordem_key" ON "QuadroParcela"("cartaoId", "ordem");
ALTER TABLE "QuadroAnexo" ADD COLUMN "parcelaId" UUID REFERENCES "QuadroParcela"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "QuadroAnexo_parcelaId_idx" ON "QuadroAnexo"("parcelaId");
