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
    chave: '6720096c-fb1d-41c2-9ebd-98620ba166d5',
    tipoChave: 'Chave aleatória',
    beneficiario: 'Marco Antonio Hygino Barcellos',
    cidade: 'BRASIL',
    instrucao:
      'Copie o código Pix Copia e Cola abaixo e cole na opção "Pix Copia e Cola" no aplicativo do seu banco (o valor total já vai preenchido).'
  },

  // Administradores autorizados a receber notificações e confirmar pagamentos
  administradores: [
    {
      id: 'adm-01',
      nome: 'Tiago Nobre',
      whatsappCodigoPais: '55',
      whatsappNumero: '85985398223',
      whatsappExibicao: '85 985398223',
      telegramUsername: 'tiag0w',
      telegramChatId: ''
    },
    {
      id: 'adm-02',
      nome: 'Marco Antonio Hygino Barcellos',
      whatsappCodigoPais: '55',
      whatsappNumero: '27997317564',
      whatsappExibicao: '27 997317564',
      telegramUsername: 'marcohygino',
      telegramChatId: ''
    }
  ],

  // WhatsApp principal do administrador (mantido para compatibilidade)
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
    botaoCopiarPixCopiaECola: 'Copiar Pix Copia e Cola',
    botaoPixCopiaEColaCopiado: 'Pix Copia e Cola copiado!',
    botaoCopiarPix: 'Copiar chave Pix',
    botaoPixCopiado: 'Chave Pix copiada!',
    botaoWhatsApp: 'Avisar o administrador pelo WhatsApp',
    popupTitulo: 'Reserva confirmada!',
    popupSubtitulo: 'Seus números estão reservados por até 2 horas.',
    popupMensagemFoto:
      'Tire uma foto ou print deste comprovante de reserva para guardar seus números com segurança.',
    popupBotaoOk: 'OK'
  }
};
