ALTER TABLE "QuadroCartao" ADD COLUMN "concluido" BOOLEAN NOT NULL DEFAULT false;

UPDATE "QuadroCartao" AS cartao
SET "concluido" = true
FROM "QuadroColuna" AS coluna
WHERE cartao."colunaId" = coluna.id
  AND coluna.nome ~* '^[[:space:]]*(conclu[ií]dos?|entregues?)([^[:alpha:][:digit:]]|$)';
