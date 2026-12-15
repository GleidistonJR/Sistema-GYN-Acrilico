-- CreateTable
CREATE TABLE "QuadroColuna" (
    "id" UUID NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuadroColuna_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuadroCartao" (
    "id" UUID NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "descricao" TEXT NOT NULL DEFAULT '',
    "colunaId" UUID NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "arquivadoEm" TIMESTAMP(3),

    CONSTRAINT "QuadroCartao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuadroEspelho" (
    "cartaoId" UUID NOT NULL,
    "colunaId" UUID NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuadroEspelho_pkey" PRIMARY KEY ("cartaoId","colunaId")
);

-- CreateTable
CREATE TABLE "QuadroComentario" (
    "id" UUID NOT NULL,
    "cartaoId" UUID NOT NULL,
    "autorId" TEXT NOT NULL,
    "autor" VARCHAR(160) NOT NULL,
    "texto" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuadroComentario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuadroChecklist" (
    "id" UUID NOT NULL,
    "cartaoId" UUID NOT NULL,
    "titulo" VARCHAR(200) NOT NULL,
    "concluido" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuadroChecklist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuadroAnexo" (
    "id" UUID NOT NULL,
    "cartaoId" UUID NOT NULL,
    "nome" VARCHAR(240) NOT NULL,
    "mime" VARCHAR(100) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuadroAnexo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuadroCartao_colunaId_arquivadoEm_criadoEm_idx" ON "QuadroCartao"("colunaId", "arquivadoEm", "criadoEm");

-- CreateIndex
CREATE INDEX "QuadroCartao_arquivadoEm_criadoEm_idx" ON "QuadroCartao"("arquivadoEm", "criadoEm");

-- CreateIndex
CREATE INDEX "QuadroEspelho_colunaId_criadoEm_idx" ON "QuadroEspelho"("colunaId", "criadoEm");

-- CreateIndex
CREATE INDEX "QuadroComentario_cartaoId_criadoEm_idx" ON "QuadroComentario"("cartaoId", "criadoEm");

-- CreateIndex
CREATE INDEX "QuadroChecklist_cartaoId_criadoEm_idx" ON "QuadroChecklist"("cartaoId", "criadoEm");

-- CreateIndex
CREATE INDEX "QuadroAnexo_cartaoId_criadoEm_idx" ON "QuadroAnexo"("cartaoId", "criadoEm");

-- AddForeignKey
ALTER TABLE "QuadroCartao" ADD CONSTRAINT "QuadroCartao_colunaId_fkey" FOREIGN KEY ("colunaId") REFERENCES "QuadroColuna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuadroEspelho" ADD CONSTRAINT "QuadroEspelho_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuadroEspelho" ADD CONSTRAINT "QuadroEspelho_colunaId_fkey" FOREIGN KEY ("colunaId") REFERENCES "QuadroColuna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuadroComentario" ADD CONSTRAINT "QuadroComentario_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuadroChecklist" ADD CONSTRAINT "QuadroChecklist_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuadroAnexo" ADD CONSTRAINT "QuadroAnexo_cartaoId_fkey" FOREIGN KEY ("cartaoId") REFERENCES "QuadroCartao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
