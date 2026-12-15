import 'server-only';

export function quadroLocalAtivo() {
  return process.env.GYN_QUADRO_LOCAL === '1';
}
