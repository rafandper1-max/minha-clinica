/**
 * Colunas das planilhas de importação. O cabeçalho é reconhecido sem acento e sem
 * diferenciar maiúsculas, e cada coluna aceita nomes alternativos (aliases), para que
 * planilhas exportadas de outros sistemas funcionem com poucos ajustes.
 */
export type ColumnDef = { key: string; header: string; aliases?: string[]; required?: boolean; example: string; help: string; width?: number };

export const PATIENT_COLUMNS: ColumnDef[] = [
  { key: "nome", header: "Nome completo", aliases: ["nome", "paciente", "nome do paciente"], required: true, example: "Maria Aparecida Souza", help: "Obrigatório.", width: 32 },
  { key: "cpf", header: "CPF", aliases: ["cpf do paciente"], example: "529.982.247-25", help: "Com ou sem pontos. Evita cadastro duplicado.", width: 16 },
  { key: "rg", header: "RG", example: "12.345.678-9", help: "", width: 14 },
  { key: "nascimento", header: "Data de nascimento", aliases: ["nascimento", "data nascimento", "dt nascimento", "data de nasc", "data nasc"], example: "10/03/2015", help: "dd/mm/aaaa.", width: 16 },
  { key: "email", header: "E-mail", aliases: ["email"], example: "maria@email.com", help: "", width: 24 },
  { key: "telefone", header: "Telefone", aliases: ["fone", "tel", "telefone fixo"], example: "(16) 3333-4444", help: "Qualquer formato.", width: 16 },
  { key: "whatsapp", header: "WhatsApp", aliases: ["celular", "whats", "telefone celular"], example: "(16) 99999-1234", help: "Qualquer formato.", width: 16 },
  { key: "instagram", header: "Instagram", example: "@mariasouza", help: "", width: 16 },
  { key: "endereco", header: "Endereço", aliases: ["endereco completo", "logradouro"], example: "Rua das Flores, 100 - Centro", help: "", width: 32 },
  { key: "respNome", header: "Responsável - nome", aliases: ["responsavel", "nome do responsavel", "responsavel nome", "mae", "nome da mae"], example: "Ana Souza", help: "Para crianças ou dependentes.", width: 24 },
  { key: "respParentesco", header: "Responsável - parentesco", aliases: ["parentesco"], example: "Mãe", help: "", width: 14 },
  { key: "respCpf", header: "Responsável - CPF", aliases: ["cpf do responsavel", "cpf responsavel"], example: "", help: "", width: 16 },
  { key: "respTelefone", header: "Responsável - telefone", aliases: ["telefone do responsavel", "telefone responsavel"], example: "(16) 99999-1234", help: "", width: 18 },
  { key: "convenio", header: "Convênio", aliases: ["convenio", "plano de saude", "operadora"], example: "Particular", help: "Nome igual ao cadastrado em Configurações > Convênios. Vazio = particular.", width: 18 },
  { key: "plano", header: "Plano", example: "", help: "", width: 14 },
  { key: "carteirinha", header: "Nº da carteirinha", aliases: ["carteirinha", "numero da carteirinha", "matricula", "n carteirinha"], example: "", help: "Obrigatório se informar convênio (exceto Particular).", width: 18 },
  { key: "validade", header: "Validade da carteirinha", aliases: ["validade"], example: "", help: "dd/mm/aaaa.", width: 16 },
  { key: "alerta", header: "Observação importante", aliases: ["alerta", "observacoes importantes", "observacao importante"], example: "Prefere horários à tarde", help: "Aparece em destaque na ficha e na agenda.", width: 28 },
  { key: "obs", header: "Outras observações", aliases: ["observacoes", "observacao", "obs"], example: "", help: "", width: 28 },
  { key: "codigo", header: "Código no sistema anterior", aliases: ["codigo", "id", "id antigo", "prontuario", "n prontuario", "codigo do paciente"], example: "1234", help: "Opcional. Ajuda a ligar os atendimentos ao paciente certo.", width: 16 },
];

export const APPOINTMENT_COLUMNS: ColumnDef[] = [
  { key: "codigo", header: "Código do paciente", aliases: ["codigo", "codigo no sistema anterior", "id paciente", "prontuario"], example: "1234", help: "Mesmo código da aba Pacientes (se houver).", width: 14 },
  { key: "paciente", header: "Paciente", aliases: ["nome", "nome do paciente", "nome completo"], required: true, example: "Maria Aparecida Souza", help: "Obrigatório. Paciente já cadastrado ou na aba Pacientes.", width: 30 },
  { key: "cpf", header: "CPF do paciente", aliases: ["cpf"], example: "529.982.247-25", help: "Ajuda a achar o paciente certo.", width: 16 },
  { key: "data", header: "Data", aliases: ["data do atendimento", "dia"], required: true, example: "15/01/2027", help: "Obrigatório. dd/mm/aaaa. Data passada = histórico; futura = agenda.", width: 13 },
  { key: "hora", header: "Hora", aliases: ["horario", "hora inicio", "inicio"], required: true, example: "14:00", help: "Obrigatório. hh:mm.", width: 9 },
  { key: "profissional", header: "Profissional", aliases: ["terapeuta", "fonoaudiologa", "psicologa", "atendente"], required: true, example: "", help: "Obrigatório. Nome como está em Configurações > Profissionais.", width: 24 },
  { key: "servico", header: "Serviço", aliases: ["servico", "procedimento", "tipo de atendimento", "tipo"], required: true, example: "", help: "Obrigatório. Nome como está em Configurações > Serviços.", width: 26 },
  { key: "sala", header: "Sala", example: "", help: "Opcional. Vazio = o sistema escolhe uma sala livre.", width: 16 },
  { key: "situacao", header: "Situação", aliases: ["status", "situacao do atendimento", "presenca"], example: "Realizado", help: "Agendado, Confirmado, Realizado, Faltou ou Cancelado. Vazio = Realizado (passado) ou Agendado (futuro).", width: 13 },
  { key: "convenio", header: "Convênio", aliases: ["convenio", "plano de saude"], example: "", help: "Vazio = particular.", width: 16 },
  { key: "valor", header: "Valor (R$)", aliases: ["valor", "preco"], example: "", help: "Vazio = preço do serviço.", width: 11 },
  { key: "obs", header: "Observação", aliases: ["observacao", "observacoes", "obs"], example: "", help: "", width: 26 },
];

export const STATUS_OPTIONS = ["Agendado", "Confirmado", "Realizado", "Faltou", "Cancelado"];
