/** Mensagens legíveis para erros recebidos do Supabase/PostgREST e do navegador. */
export function readableError(error:unknown):string{
 if(typeof error==='string'&&error.trim()&&error.trim()!=='[object Object]')return error.trim();
 if(error instanceof Error&&error.message.trim()&&error.message.trim()!=='[object Object]')return error.message.trim();
 if(error&&typeof error==='object'){
  const value=error as Record<string,unknown>;
  for(const key of ['message','error_description','details','hint'] as const){
   const message=value[key];
   if(typeof message==='string'&&message.trim()&&message.trim()!=='[object Object]')return message.trim();
  }
 }
 return 'Não foi possível completar a operação. Confira a conexão e tente novamente.';
}

/**
 * Na finalização do caixa, traduza a rejeição de estoque em instrução acionável,
 * sem criar pedido falso ou descartar o carrinho não salvo.
 */
export function checkoutErrorMessage(error:unknown):string{
 const message=readableError(error);
 if(/^(?:Estoque insuficiente de |Fardos fechados insuficientes de |Fardos insuficientes para abrir: )/i.test(message)){
  return message+'. A venda não foi registrada. Vá à aba Estoque e registre a entrada do produto ou revise a opção Controlar estoque. Depois, tente finalizar novamente.';
 }
 if(message==='Failed to fetch'||message==='NetworkError when attempting to fetch resource.'){
  return 'Não foi possível confirmar a venda pela conexão. Antes de tentar outra vez, confira o Histórico de vendas para evitar duplicidade.';
 }
 return message;
}
