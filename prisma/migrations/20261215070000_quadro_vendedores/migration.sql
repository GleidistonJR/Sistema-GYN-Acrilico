ALTER TABLE "QuadroCartao"
  ADD COLUMN "responsaveisSistema" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "responsavelVendaDefinido" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "EnvioVenda" ADD COLUMN "atribuirResponsavelQuadro" BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE "QuadroCartao"
SET "responsaveisSistema" = "responsavelIds",
    "responsavelIds" = ARRAY[]::TEXT[],
    "responsaveisTrello" = ARRAY[]::TEXT[]
WHERE "origemTrello" IS NULL AND cardinality("responsavelIds") > 0;
