ALTER TABLE "EnvioVenda" ADD COLUMN "quadroCartaoId" UUID;
ALTER TABLE "QuadroCartao" ADD COLUMN "detalhesImportadosEm" TIMESTAMP(3);
ALTER TABLE "QuadroChecklist" ADD COLUMN "grupoNome" TEXT, ADD COLUMN "removidoEm" TIMESTAMP(3);
ALTER TABLE "QuadroAnexo" ADD COLUMN "arquivoLocal" BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN "urlExterna" TEXT,
  ADD COLUMN "arquivoOrigem" TEXT, ADD COLUMN "erroImportacao" INTEGER;
ALTER TABLE "QuadroCartao" ALTER COLUMN "titulo" TYPE TEXT;
ALTER TABLE "QuadroChecklist" ALTER COLUMN "titulo" TYPE TEXT;
ALTER TABLE "QuadroAnexo" ALTER COLUMN "nome" TYPE TEXT;
