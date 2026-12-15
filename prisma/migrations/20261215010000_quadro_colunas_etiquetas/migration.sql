-- AlterTable
ALTER TABLE "QuadroColuna" ADD COLUMN     "origemTrello" VARCHAR(24),
ADD COLUMN     "posicao" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "QuadroCartao" ADD COLUMN     "origemTrello" VARCHAR(24);

-- AlterTable
ALTER TABLE "QuadroEspelho" ADD COLUMN     "origemTrello" VARCHAR(24);

-- AlterTable
ALTER TABLE "QuadroComentario" ADD COLUMN     "origemTrello" VARCHAR(24);

-- AlterTable
ALTER TABLE "QuadroChecklist" ADD COLUMN     "grupoTrello" VARCHAR(24),
ADD COLUMN     "origemTrello" VARCHAR(24);

-- AlterTable
ALTER TABLE "QuadroAnexo" ADD COLUMN     "origemTrello" VARCHAR(24);

-- CreateTable
CREATE TABLE "QuadroEtiqueta" (
    "id" UUID NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "chave" VARCHAR(80) NOT NULL,
    "cor" VARCHAR(16) NOT NULL,
    "origemTrello" VARCHAR(24),

    CONSTRAINT "QuadroEtiqueta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_QuadroCartaoToQuadroEtiqueta" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "QuadroEtiqueta_chave_key" ON "QuadroEtiqueta"("chave");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroEtiqueta_origemTrello_key" ON "QuadroEtiqueta"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "_QuadroCartaoToQuadroEtiqueta_AB_unique" ON "_QuadroCartaoToQuadroEtiqueta"("A", "B");

-- CreateIndex
CREATE INDEX "_QuadroCartaoToQuadroEtiqueta_B_index" ON "_QuadroCartaoToQuadroEtiqueta"("B");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroColuna_origemTrello_key" ON "QuadroColuna"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroCartao_origemTrello_key" ON "QuadroCartao"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroEspelho_origemTrello_key" ON "QuadroEspelho"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroComentario_origemTrello_key" ON "QuadroComentario"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroChecklist_origemTrello_key" ON "QuadroChecklist"("origemTrello");

-- CreateIndex
CREATE UNIQUE INDEX "QuadroAnexo_origemTrello_key" ON "QuadroAnexo"("origemTrello");

-- AddForeignKey
ALTER TABLE "_QuadroCartaoToQuadroEtiqueta" ADD CONSTRAINT "_QuadroCartaoToQuadroEtiqueta_A_fkey" FOREIGN KEY ("A") REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_QuadroCartaoToQuadroEtiqueta" ADD CONSTRAINT "_QuadroCartaoToQuadroEtiqueta_B_fkey" FOREIGN KEY ("B") REFERENCES "QuadroEtiqueta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

WITH ordenadas AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY "criadaEm", id) - 1 AS posicao
  FROM "QuadroColuna"
)
UPDATE "QuadroColuna" SET "posicao" = ordenadas.posicao
FROM ordenadas WHERE "QuadroColuna".id = ordenadas.id;
