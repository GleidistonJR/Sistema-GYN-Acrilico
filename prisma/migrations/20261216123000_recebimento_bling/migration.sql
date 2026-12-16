ALTER TABLE "QuadroParcela" ADD COLUMN "contaReceberBling" TEXT;
CREATE UNIQUE INDEX "QuadroParcela_contaReceberBling_key" ON "QuadroParcela"("contaReceberBling");
