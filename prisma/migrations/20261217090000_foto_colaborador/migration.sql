CREATE TABLE "FotoColaborador" (
  "colaboradorId" INTEGER NOT NULL,
  "dados" BYTEA NOT NULL,
  "atualizadoEm" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FotoColaborador_pkey" PRIMARY KEY ("colaboradorId"),
  CONSTRAINT "FotoColaborador_colaboradorId_fkey" FOREIGN KEY ("colaboradorId")
    REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
