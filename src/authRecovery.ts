/**
 * Password reset must always return to the GELADÃO public app.
 * Using window.location.origin can create localhost links when reset is
 * initiated on a developer/test instance, which are inaccessible to cashiers.
 *
 * The URL also needs to be allowlisted in Supabase Auth > URL Configuration.
 */
export const PASSWORD_RECOVERY_REDIRECT='https://geladao.villeimobiliario.workers.dev/?recover=1';

export function recoveryLinkError(search:string,hash:string):string{
 const query=new URLSearchParams(search);
 const fragment=new URLSearchParams(hash.startsWith('#')?hash.slice(1):hash);
 const err=fragment.get('error')||query.get('error');
 const code=fragment.get('error_code')||query.get('error_code');
 if(!err&&!code)return '';
 if(code==='otp_expired'||code==='otp_disabled'||code==='otp_error')
  return 'O link de recuperação expirou ou já foi utilizado. Solicite um novo e abra apenas o e-mail mais recente.';
 return 'Não foi possível validar o link de recuperação. Solicite um novo e-mail e tente novamente.';
}
