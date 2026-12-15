ALTER TABLE "User" ADD COLUMN "quadroOrdenacaoColunas" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "QuadroCartao"
  ADD COLUMN "autorRegistradoNoQuadro" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "responsaveisTrello" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
