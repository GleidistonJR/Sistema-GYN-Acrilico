ALTER TABLE "QuadroComentario" ADD COLUMN "atividade" BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX "QuadroComentario_cartaoId_atividade_criadoEm_idx"
  ON "QuadroComentario" ("cartaoId", "atividade", "criadoEm");
