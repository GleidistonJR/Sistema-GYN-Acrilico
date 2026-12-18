CREATE TABLE "RegraRespostaAutomatica" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "nome" VARCHAR(100) NOT NULL,
  "texto" VARCHAR(4000) NOT NULL,
  "ativa" BOOLEAN NOT NULL DEFAULT false,
  "dias" INTEGER[] NOT NULL,
  "horarioInicio" VARCHAR(5) NOT NULL,
  "horarioFim" VARCHAR(5) NOT NULL,
  "dataInicio" VARCHAR(10),
  "dataFim" VARCHAR(10),
  "prioridade" INTEGER NOT NULL DEFAULT 10,
  "intervaloHoras" INTEGER NOT NULL DEFAULT 12,
  "usuarioId" TEXT NOT NULL,
  "atualizadoEm" TIMESTAMP(3) NOT NULL
);
ALTER TABLE "MensagemWhatsApp"
  ADD COLUMN "respostaAutomaticaProcessadaEm" TIMESTAMP(3),
  ADD COLUMN "regraAutomaticaId" TEXT;
