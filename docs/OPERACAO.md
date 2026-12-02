# GELADÃO · Implantação e operação

## Infraestrutura independente
- GitHub: villeimobiliario-debug/GELADAO
- Cloudflare Worker: geladao
- Supabase: projeto ugtypmwxptmlqabgugxv, separado do VILLE Imobiliário
- React + TypeScript + Vite; PostgreSQL com RLS em nove tabelas
- Pedidos e estoque registrados por funções transacionais: save_order, advance_delivery, cancel_order

## Como ativar o primeiro administrador
1. Acesse o site do GELADÃO no Cloudflare.
2. Na tela de login, use **Solicitar acesso** com e-mail válido e senha forte. Não envie senhas no chat.
3. Confirme o e-mail, se o Supabase solicitar.
4. O proprietário aprova o usuário, após conferir o e-mail no painel Authentication > Users. SQL:

~~~sql
insert into public.staff_profiles(user_id,display_name,role,active)
select id,split_part(email,'@',1),'admin',true
from auth.users
where email='SUBSTITUA_PELO_EMAIL_DO_ADMIN'
on conflict(user_id) do update set role='admin',active=true;
~~~

Para operadores: role='operador'. Somente pessoas verificadas e autorizadas devem receber perfil ativo.

## Funcionalidades integradas
- Login, permissões e cadastro de perfis
- Dashboard: vendas, lucro bruto dos produtos, ticket, pedidos, canais e filtros por período
- Produtos, categorias, preços de custo/venda e estoque opcional
- Clientes com endereços inteiramente opcionais
- Vendas Balcão/Delivery com desconto, pagamento e edição posterior
- Delivery Kanban: Pedidos, Entregues e Aguardando pagamento
- Histórico, exportação CSV, cancelamento (admin), impressão de cupom não fiscal 80 mm
- Atalhos de teclado, Enter e busca de cliente dentro da venda

## Cuidados de operação
- O primeiro usuário precisa ser criado e autorizado antes dos testes com vendas reais.
- O cupom impresso **não substitui** documento fiscal legalmente exigido.
- Impressão usa o diálogo do navegador; modo silencioso depende do modelo e de uma ponte local.
- Relatórios atualmente consultam até 5.000 pedidos recentes; para volumes maiores, implantar paginação/agregação SQL.
- Não foi implementada abertura/fechamento de caixa, por decisão da distribuidora.
- O lucro exibido calcula venda de itens menos custo de mercadorias e descontos; não é lucro líquido empresarial.
- Pagamento recebido é confirmado manualmente, sem conciliação bancária.
- Exige testes de ponta a ponta autenticados antes de produção, incluindo edição, estoques concorrentes e impressora.

## Proteções
- Nunca salvar senhas nem chaves secretas/service_role no repositório.
- O frontend usa apenas chave publicável; dados protegidos por RLS e regras do banco.
- Pedidos/estoque são alterados por funções transacionais e verificações de perfil.
- Atualizações usam controle de versão para impedir sobrescrita simultânea.
- Usuarios sem perfil ativo não têm autorização para consultar dados.
- Arquivo supabase/schema.sql é snapshot para um Supabase novo; não reaplicar no banco atual.

## Recuperação de senha (produção)
Projeto GELADÃO exclusivo: `ugtypmwxptmlqabgugxv`.

**Configuração necessária no Supabase Dashboard → Authentication → URL Configuration:**
- **Site URL:** `https://geladao.villeimobiliario.workers.dev`
- **Redirect URLs:** adicionar exatamente `https://geladao.villeimobiliario.workers.dev/?recover=1`

O código envia sempre o link de recuperação para este endereço, não para `localhost:3000`.
Confirme também em **Authentication → Email Templates → Reset Password** que o link usa
`{{ .ConfirmationURL }}`; o modelo padrão tem essa variável.
Se o e-mail estiver sendo inspecionado antecipadamente por provedores de segurança,
o token pode ser consumido antes da abertura pelo usuário. Solicite um novo e-mail,
use somente o mais recente e abra-o uma vez. Não compartilhe links com tokens.
A aplicação trata URLs com `error_code=otp_expired` e apresenta uma opção para
solicitar outro link, mas não consegue alterar as configurações do Auth via frontend.

## Exclusão de vendas finalizadas e testes (administrador)
- Em **Relatórios → Histórico de vendas**, use **Excluir** na linha ou selecione várias e clique **Excluir selecionadas** (até 100 por vez).
- Não há confirmação por digitação ou janela adicional: clique em **Excluir** ou **Excluir selecionadas (N)** para executar a ação.
- A operação chama `public.exclude_test_orders(jsonb)`, exclusiva do administrador.
- A exclusão é **lógica e auditada**: o registro recebe status `cancelled`, sai do histórico normal, dos indicadores e dos relatórios CSV, mas permanece disponível em **Ver canceladas** e nos eventos de auditoria.
- Estoque controlado vendido é devolvido pela rotina existente `cancel_order`.
- Vendas fiadas ainda não recebidas são desvinculadas do saldo devedor; vendas fiadas **com recebimentos já distribuídos são bloqueadas**, exigindo conciliação manual.
- Exclusão em lote é transacional: se uma venda falhar ou sofrer alteração de versão, nenhuma é alterada no lote.
- A exclusão não devolve dinheiro ao cliente, não estorna Pix nem cartão e não altera liquidação externa.
- Não apagar pedidos diretamente via SQL; usar exclusivamente a função transacional.

## Excluir produto sem confirmação (administrador)
- Em **Produtos**, clique em **Excluir** na linha do produto. Não há janela de confirmação.
- O item fica `active=false`, sai imediatamente da lista padrão e deixa de aparecer nas buscas de venda; não é removido fisicamente do banco.
- Essa estratégia preserva vínculos com vendas antigas, relatórios, registros de estoque e auditoria.
- Para recuperar um cadastro, marque **Mostrar excluídos** e clique **Restaurar**.
- A exclusão/restauração chama `public.set_product_active(uuid,boolean)`, que verifica se o usuário tem autorização de administrador.
- Excluir um produto não apaga ou altera vendas já realizadas nem zera seu estoque. Os códigos cadastrados continuam reservados ao produto arquivado.

## Experiência mobile exclusiva (até 720px)
- O desktop mantém o desenho atual; os ajustes de disposição, tamanho e interação são ativados apenas em telas menores.
- Barra de navegação inferior: Início, Balcão, Delivery, Fiados e Mais. O item **Mais** abre o menu com Estoque, Produtos, Clientes, Relatórios e Configurações. O menu é fechado ao selecionar um módulo ou tocar no fundo escurecido.
- Delivery: três etapas em abas grandes com contadores (Pedidos, A receber, Entregues); navegação por toque ou gesto horizontal. Cada etapa mostra seus cartões e ações já existentes. Nova venda ocupa a tela inteira e mostra um acesso fixo ao resumo.
- Balcão: campos maiores, busca e seleção de produto, carrinho em cartões verticais, total/ação de pagamento acessíveis no rodapé da janela. Botão visível **Abrir PDV Delivery** preserva o carrinho pausado via fluxo F9.
- Dashboard: indicadores em duas colunas, gráficos e filtros encaixados. Fiados: consultas e recebimentos adaptados ao toque.
- Produtos e Clientes: tabelas passam a cartões com informações e ações na vertical. Estoque: mercadorias em cartões mantendo ajustes e histórico acessíveis.
- Nenhuma mudança nas RPCs, vendas, valores, caixa, fiados, autenticação, impressão ou regras de estoque. Layout e UX mobile somente.
- As telas de vendas cobrem a navegação inferior enquanto um formulário/modal está aberto.
- Checklist mobile de QA: 360x780 e 390x844 (Android/iPhone), 720px, toque em todos os botões, simular venda balcão/delivery sem confirmar compra real, rolagem do resumo, teclado virtual e nenhuma quebra de menu. Testar também desktop 1024/1440.

## Produtos: navegação por categorias (desktop e mobile)
- **Produtos** agora abre uma tela com os cartões das categorias cadastradas e suas quantidades de produtos ativos; não exibe mais todos os produtos misturados.
- Ao tocar ou clicar em uma categoria, aparecem somente seus produtos. O botão **Todas as categorias** retorna ao catálogo.
- Dentro de cada categoria há busca específica por nome, código de barras ou SKU e opção para o administrador **Mostrar excluídos**, **Editar**, **Excluir** e **Restaurar**. São mantidas as regras de exclusão lógica, estoque e histórico.
- O botão **+ Adicionar produto** fica na categoria aberta e preenche automaticamente o campo Categoria. O operador pode alterar a categoria pelo seletor do formulário, se necessário.
- **Sem categoria** exibe produtos antigos sem vínculo de categoria e permite novos cadastros sem categoria. Não há migração de registros existentes nem alteração automática dos produtos.
- Administradores podem criar categorias pela opção **+ Nova categoria** na tela inicial. Depois de salvar, o sistema abre a categoria nova para cadastrar produtos.
- Categorias vazias aparecem normalmente. Categorias inativas podem ser consultadas, mas não permitem cadastrar produtos novos.
- A nova navegação é aplicada tanto no desktop quanto no mobile; os demais módulos, vendas, fiados e banco permanecem inalterados.

### Verificação funcional
- Abrir Produtos: mostrar somente categorias, incluindo Sem categoria.
- Abrir Cervejas, buscar produto, editar e voltar; as categorias permanecem separadas.
- Adicionar produto dentro de Cervejas: formulário já seleciona Cervejas.
- Em Sem categoria: ver produtos antigos sem categoria, cadastrar item opcionalmente sem categoria.
- Excluir e restaurar com Mostrar excluídos, conferir contadores e filtros.
- Criar categoria e cadastrar primeiro produto; confirmar fluxo em celular e desktop.

## Personalização de categorias: nome e figurinha
- A tela **Produtos → Categorias** apresenta **Editar nome e figurinha** em cada categoria cadastrada, apenas para administradores.
- O editor permite mudar o nome (2 a 80 caracteres), escolher entre 16 figurinhas/ícones prontos ou colar outro emoji, e visualizar uma prévia antes de salvar.
- **Nova categoria** usa o mesmo seletor de ícones, com o valor inicial 📦.
- A figurinha é persistida em `public.categories.icon`; a migração inicial preenche os pictogramas anteriores de Água, Cervejas, Refrigerantes, Energéticos, Gelo e Carvão, sem modificar seus IDs.
- O nome e a figurinha são alterados via `UPDATE public.categories` e políticas RLS existentes `categories_admin_update`; não existem novas autorizações para operadores.
- Ao salvar uma categoria, o identificador **não muda**. Produtos cadastrados, estoque, vendas, histórico e demais dados continuam associados à mesma categoria.
- Dentro de uma categoria, **Editar categoria** também abre o editor. O grupo automático **Sem categoria** não pode ser renomeado porque não é uma categoria persistida.
- Verificar em desktop e mobile: criar com emoji, renomear e trocar emoji, retornar ao catálogo, atualizar página e confirmar persistência; tentar nome duplicado e verificar tratamento do erro.

## Cadastro de produto simplificado
- Depois de entrar na categoria em **Produtos**, o formulário **Cadastrar produto** não oferece mais seletor de Categoria: o ID da categoria já é atribuído automaticamente ao abrir o cadastro.
- Os campos visuais **Código de barras**, **SKU** e **Código de barras do fardo** foram ocultados do cadastro e da edição, por não serem usados no fluxo simplificado de operação.
- Códigos antigos continuam preservados nos registros do banco de dados e no payload de atualização de produto; a simplificação não limpa dados históricos nem desativa a leitura de códigos já existentes no caixa.
- Produtos da seção **Sem categoria** continuam sendo cadastrados sem categoria. Editar produtos existentes mantém a categoria original.
- Continuam disponíveis: Nome, Unidade, Preço de compra, Preço de venda, Vender também em fardos, Controlar estoque, Produto ativo e Salvar produto.
- Mudança somente na interface: não exige migração SQL nem altera pedidos, preços ou saldos existentes.

## Indicador automático de margem bruta no cadastro
- Em **Produtos → categoria → Adicionar produto** e **Editar produto**, um campo discreto abaixo de Preço de compra e Preço de venda mostra **Margem bruta estimada (%)** em tempo real.
- Fórmula: `(preço de venda - preço de compra) / preço de venda × 100`, diferente da porcentagem de acréscimo sobre o custo (*markup*). Ex.: compra R$ 6,00, venda R$ 10,00 → margem bruta **40,0%**.
- Venda igual a zero ou preços inválidos exibem um travessão, evitando divisão por zero. Venda inferior ao custo exibe percentual negativo em vermelho; margem zero aparece em tom neutro.
- É uma estimativa por unidade **antes de taxas, impostos, fretes e despesas**; não corresponde ao lucro líquido. Para produto com estoque controlado, a edição usa o custo médio já apresentado pelo sistema.
- O indicador é somente de leitura, não altera nem salva preços, percentuais ou dados de produtos, e funciona em computador e celular.

## Falha ao confirmar pagamento com estoque zerado (01/12/2026)
- Diagnóstico em registros reais: tentativas de checkout no cartão falharam com `Estoque insuficiente de SPATEN LN`. O produto estava com **Controlar estoque** ativado e **quantidade zero**; o backend negou a venda corretamente e não gravou pedido.
- A interface exibia `[object Object]` porque tentava converter um erro PostgREST simples em string. O novo tratamento lê `error.message` e apresenta a causa em linguagem clara, sem criar venda inexistente.
- Ao ocorrer estoque insuficiente, a tela de pagamento informa que a venda não foi registrada, orienta acessar **Estoque** para fazer entrada do produto ou revisar a opção de controle, e oferece **Voltar ao Balcão e corrigir**, preservando os itens do carrinho.
- Se o cartão já foi cobrado na maquininha, a tela alerta para **não cobrar novamente**. Após regularizar estoque e concluir uma venda com êxito, o Balcão mantém o retorno já existente à nova venda, com o foco no campo de produtos.
- O backend e as regras de saldo não foram afrouxados. Nenhum estoque foi alterado nem qualquer venda de teste lançada nesta correção.
- Testes automatizados reproduzem a resposta `{message:'Estoque insuficiente de SPATEN LN', code:'P0001'}` e verificam que a mensagem real aparece corretamente.

## Vendas com estoque zero ou negativo (01/12/2026)
- **Balcão e Delivery:** produtos ativos podem ser vendidos mesmo com **Controlar estoque** ligado e saldo zero ou negativo. Não há confirmação adicional. As modalidades cartão, Pix, dinheiro, fiado e pagamento dividido continuam seguindo suas regras.
- **Baixa de estoque real:** a venda mantém a movimentação e o débito; ex.: 0 unidade, venda de 3 → **-3 unidades**. O histórico da venda e de movimentos não é desativado.
- **Fardos:** saldo de fardos fechados pode ficar negativo quando o pedido inclui um fardo sem estoque; unidades avulsas podem ficar negativas quando todos os fardos disponíveis foram abertos. O total é sempre `fardos fechados × unidades por fardo + unidades avulsas`. Mantém a mesma regra em edição/cancelamento.
- **Reposição:** entradas posteriores podem diminuir a dívida, inclusive enquanto o saldo continuar negativo. Entrada de fardos abre automaticamente a quantidade necessária para abater dívida de avulsas, e o cálculo de custo médio evita divisão por zero ou custos negativos ao sair de um estoque devedor.
- **Indicadores:** saldo negativo fica em destaque na aba Estoque, dentro do filtro **Zerados / negativos**. Reposição inteligente leva em conta os déficits. O valor monetário do estoque considera só quantidades positivas (não trata dívida como ativo).
- **Segurança:** continuam valendo autenticação, checagem de usuário/administrador, limites de quantidades, transações, idempotência por request_id, preços, estoques controlados e trilha de auditoria.
- O saldo negativo é **pendência de mercadoria**, não venda fictícia. Ajustes de inventário continuam exigindo motivo, e **somente administradores** lançam entradas.
- A alteração de banco é feita em `supabase/permitir-venda-estoque-negativo.sql` e não corrige saldos antigos nem realiza vendas ao aplicar.
- Para testar no aplicativo publicado após deploy: selecionar produto ativo com estoque zero no Balcão, finalizar no cartão; o cupom e a próxima venda devem seguir normalmente. Conferir -1 no Estoque. Cadastrar entrada e conferir recomposição. Repetir com venda de fardo e no Delivery.

## Preço unitário editável durante a venda do Balcão
- O campo **Preço unitário / Preço por fardo** na área de inclusão de produtos agora é editável diretamente, sem novo botão, lápis ou menu.
- Ao escolher um produto, o valor do campo começa sempre no **preço cadastrado**. Ao escolher Fardo, muda automaticamente para o preço cadastrado do fardo; ao escolher Unidade, volta para o preço cadastrado por unidade.
- O operador continua podendo confirmar a quantidade com Enter, adicionando imediatamente com o preço padrão. Se quiser alterar o valor, basta pressionar **Tab a partir de Quantidade** ou tocar no próprio campo **Preço**, digitar o valor em reais (vírgula ou ponto, até duas casas decimais) e pressionar **Enter** para adicionar.
- O campo **Total do item** atualiza o cálculo conforme quantidade e preço digitado. Preço vazio, negativo ou acima do limite não é aceito; o produto não é adicionado até corrigir.
- O preço especial é aplicado **somente à linha da venda**, refletido no resumo, total, pagamento, histórico, cupom e custo/lucro calculado pelo servidor. **Não altera o preço do cadastro do produto**.
- Se o mesmo produto e apresentação forem adicionados mais de uma vez, a linha será consolidada, somando quantidades e adotando o **último preço informado** para toda a linha, pois o banco não aceita duas linhas com mesmo produto e apresentação.
- Para autorizar operadores do caixa, a função `save_order` passa a aceitar preço manual para **pessoas autenticadas como funcionários somente no canal Balcão**, mantendo exigência de administrador para edição de preço no Delivery.
- O rascunho de venda pausada ao alternar Balcão ↔ Delivery também guarda o preço que estava sendo digitado.
- Não inclui novos botões e não altera pagamentos, estoque, autenticação ou preços de produtos existentes. Para disponibilizar a função completa, aplicar `supabase/preco-editavel-pdv-balcao.sql` e publicar frontend no Cloudflare.

## PDV Delivery: venda rápida com teclado (02/12/2026)
- Tela de **Nova venda Delivery** reorganizada em três etapas compactas: **Cliente → Produtos → Pagamento**. O resumo fica na lateral no desktop e abaixo dos campos no mobile, com botões adequados ao toque. O layout segue a linguagem visual do PDV Balcão e preserva as colunas Kanban do Delivery.
- Ao abrir, o foco começa na busca do cliente. Digitar nome, telefone ou últimos dois dígitos. **↑/↓** muda a sugestão; **Enter** escolhe o cliente e avança diretamente para a busca dos produtos. Campo vazio + Enter pula cliente. Nome ou telefone completo não encontrado pode virar cadastro rápido; dois dígitos sem resultado exigem informar dados mais completos.
- Na busca de produtos, **↑/↓** percorre os resultados; **Enter** escolhe. Se o produto vende também fardos, surge a escolha **1 Unidade / 2 Fardo**; Enter assume Unidade. Ao escolher, o foco vai à quantidade.
- Na quantidade, **Enter adiciona** ao carrinho e devolve o foco à busca do próximo produto. Buscar vazio e pressionar Enter, com itens adicionados, avança para a taxa de entrega e depois **Enter** percorre taxa → desconto → forma de pagamento → botão Finalizar.
- **F4** volta à busca de produtos, **F5** remove o último item incluído, **F6** abre os detalhes opcionais e foca Rua, **F8** foca Forma de pagamento, **Ctrl+Enter** grava o pedido, **Esc** fecha a janela.
- Cliente, telefone, Rua, Bairro, Número, Complemento e Observações permanecem disponíveis em um grupo recolhível. Marcação de pagamento recebido, receber na entrega e valor a cobrar na entrega permanecem disponíveis.
- O resumo não fica duplicado. Mostra os produtos em linhas com quantidade ajustável, remoção individual, preço (somente para administrador) e totais atualizados. A gravação permanece na mesma RPC do Supabase, preservando descontos, taxas, dados e estoque.
- Quando o backend rejeita uma venda, a mensagem é exibida dentro do Delivery e os itens são preservados. Não houve alteração nas permissões do Supabase nem em pedidos existentes.
- Verificações recomendadas em navegador real: selecionar cliente pelo telefone, cliente novo, Enter para adicionar duas unidades, alternar unidade/fardo pelo teclado, F6 preencher endereço, F8 escolher pagamento, editar quantidade e conferir cupom. Não confirmar venda real desnecessariamente para testes.
