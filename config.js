// ============================================================
//  CONFIGURAÇÃO — é o único arquivo que precisa ser editado.
// ============================================================
//
//  Com SUPABASE_URL e SUPABASE_ANON_KEY vazios, o app roda em
//  MODO DEMONSTRAÇÃO: os dados ficam só neste navegador, com
//  medidores de exemplo. Serve para conhecer o sistema.
//
//  Para usar de verdade, siga o LEIAME.md e preencha os dois
//  campos com os dados do seu projeto no Supabase
//  (Project Settings → API). A chave "anon"/"publishable" pode
//  ficar no código: quem protege os dados são as regras do banco
//  (schema.sql). NUNCA coloque aqui a chave "service_role".

export const CONFIG = {
  SUPABASE_URL: 'https://mvhvbgusewexslyoirwa.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_FdRPmihKwMpbo8VZq1Cm0A_3Wi-Mbq4',

  // Nome que aparece no topo do app e nas etiquetas.
  NOME_EMPRESA: 'Leitura de Medidores',

  // Exigir foto do medidor em toda leitura (recomendado: true).
  FOTO_OBRIGATORIA: true,

  // Alerta quando o consumo por dia fugir da média recente em mais de X%.
  ALERTA_PCT: 50,
};
