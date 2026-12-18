ALTER TABLE "Cliente"
  ADD COLUMN "respostasAutomaticasAtivas" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "respostasAutomaticasAlteradasEm" TIMESTAMP(3);
