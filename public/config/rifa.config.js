/**
 * Configuração centralizada do aplicativo Brick Rifa.
 * Altere aqui valores, faixa de números, expiração, dados Pix, WhatsApp e textos.
 */
export const RIFA_CONFIG = {
  appName: 'Brick Rifa',
  tituloCabecalho: 'Rifa Solidária do Tijolo',
  subtituloCabecalho: 'Escolha seus números da sorte, reserve via Pix e fortaleça esta causa.',
  logoPath: '/favicon.svg',

  // Regras da rifa
  valorPorNumero: 25,
  numeroInicial: 1,
  numeroFinal: 1000,
  expiracaoHoras: 2,
  limitePorCompra: null, // null = sem limite de números por pessoa

  // Pagamento Pix (exibido apenas na tela de pagamento/confirmação)
  pix: {
    chave: '08235916703',
    tipoChave: 'CPF',
    beneficiario: 'Marco Antonio Hygino Barcellos',
    instrucao:
      'Abra o aplicativo do seu banco, escolha pagar via Pix usando a chave acima, confira o beneficiário e conclua o pagamento no valor total.'
  },

  // WhatsApp do administrador
  whatsapp: {
    codigoPais: '55',
    numero: '27997317564',
    numeroExibicao: '27 997317564',
    perguntaConfirmacao: 'Já fiz o Pix. Podem confirmar?'
  },

  // Textos editáveis de interface e mensagens
  textos: {
    passo1Titulo: '1. Escolha seus números',
    passo1Subtitulo:
      'Toque nos números disponíveis para selecionar. Reservas sem confirmação expiram após 2 horas.',
    passo2Titulo: '2. Seus dados para a reserva',
    passo2Subtitulo:
      'Preencha seu nome completo e telefone com DDD. Os dois campos são obrigatórios.',
    passo3Titulo: '3. Pagamento via Pix e envio ao administrador',
    avisoExpiracao:
      'Sua reserva fica garantida por 2 horas. Após esse prazo sem confirmação, os números voltam a ficar disponíveis.',
    lembreteWhatsApp:
      'Clique no botão abaixo para enviar seus dados ao administrador. Sem esse envio, o pagamento não pode ser confirmado.',
    orientacaoConfirmacao:
      'Após pagar, envie seus dados pelo botão e aguarde a confirmação.',
    notaConfirmacaoManual:
      'A confirmação do pagamento é feita manualmente pelo administrador na planilha após conferir o Pix.',
    botaoContinuar: 'Continuar',
    botaoVoltarSelecao: 'Voltar e alterar números',
    botaoLimparSelecao: 'Limpar seleção',
    botaoSortear: 'Selecionar aleatórios',
    botaoCopiarPix: 'Copiar chave Pix',
    botaoPixCopiado: 'Chave Pix copiada!',
    botaoWhatsApp: 'Avisar o administrador pelo WhatsApp'
  }
};
