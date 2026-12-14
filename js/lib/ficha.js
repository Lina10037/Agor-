// Campos da ficha médica (usados na área do grêmio e no portal do sócio)
export const CAMPOS_FICHA = [
  { name: 'tipo_sanguineo', label: 'Tipo sanguíneo', type: 'select', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Não sei'].map(x => ({ value: x, label: x })) },
  { name: 'alergias', label: 'Alergias', type: 'textarea' }, { name: 'medicamentos', label: 'Medicamentos de uso contínuo', type: 'textarea' },
  { name: 'condicoes', label: 'Condições de saúde (asma, diabetes, epilepsia…)', type: 'textarea' },
  { name: 'contato_nome', label: 'Contato de emergência — nome' }, { name: 'contato_telefone', label: 'Contato de emergência — telefone', type: 'tel' },
  { name: 'contato_parentesco', label: 'Parentesco' }, { name: 'plano_saude', label: 'Plano de saúde' }, { name: 'plano_numero', label: 'Nº da carteirinha do plano' },
  { name: 'observacoes', label: 'Observações', type: 'textarea' },
];
