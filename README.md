# Prova Online

Desenvolvido por **Eng. Felisbero Rodrigues**.

## Abrir o portal

Para testar no teu computador, executa `node servidor-local.cjs` nesta pasta e abre `http://127.0.0.1:8080/`. O portal carrega automaticamente as avaliações e os horários definidos em `provas.json`.

Também podes abrir `index.html` directamente no navegador. Nesse modo, o portal usa a cópia `catalogo-local.js`. Depois de editar `provas.json`, executa `node servidor-local.cjs --preparar-local` para actualizar essa cópia antes de abrir a página.

Para partilhar o registo de notas entre estudantes, executa `node servidor-local.cjs` no servidor do sistema e encaminha o endereço público para a aplicação Node. O portal lê o catálogo sempre que a página é aberta ou actualizada.

## Preparar as avaliações

Edita o ficheiro `provas.json`. A lista `provas` pode conter várias avaliações, incluindo avaliações em datas diferentes para o mesmo curso e classe, desde que os horários não se sobreponham.

| Campo | Formato |
| --- | --- |
| `curso` | Nome do curso |
| `classe` | Nome da classe, como texto |
| `inicio` e `fim` | Data e hora ISO 8601 com fuso explícito. Exemplo para Angola: `2026-12-04T09:00:00+01:00` |
| `perguntas` | Lista com pelo menos 60 perguntas. Se houver mais, o portal sorteia 60 sem repetição para cada tentativa. |
| `enunciado` | Texto da pergunta |
| `opcoes` | Lista de duas ou mais opções |
| `correta` | Posição da opção certa, começando em zero. Usa `0` para a primeira opção e `1` para a segunda |

## Regras da prova

- O estudante pode iniciar a partir da hora de abertura e antes da hora de encerramento.
- Cada pergunta tem até 30 segundos. Ao esgotar esse tempo, o portal avança e regista a pergunta como sem resposta.
- O tempo total tem o limite de 30 minutos e também respeita a hora de encerramento definida no JSON. Para garantir 30 minutos, o estudante deve iniciar até 30 minutos antes do encerramento.
- Mudar de aba ou perder o foco da janela termina a tentativa. O resultado contabiliza apenas as respostas confirmadas, com nota de 0 a 20 valores.
- O resultado fica disponível na mesma aba após recarregar, se o navegador permitir armazenamento de sessão.

Ao encerrar a prova, o servidor cria ou actualiza `resultados.json` com o nome e a nota. O mesmo nome, ignorando maiúsculas e espaços repetidos, fica bloqueado em novas tentativas. O ficheiro fica na pasta do projecto e não é servido pelo portal.

Ao abrir o HTML directamente, o registo fica no navegador e pode ser descarregado em JSON no ecrã do resultado. O bloqueio é local a esse navegador.

A avaliação é corrigida no navegador, que pode inspeccionar o gabarito e envia a nota ao servidor. O relógio local é usado para validar o horário. Como o portal identifica o estudante apenas pelo nome, dois alunos com o mesmo nome são tratados como uma só pessoa.

## Administração

Com o servidor ligado, abre `http://127.0.0.1:8080/admin` ou usa o link **Administração** no portal. O navegador pede o e-mail e a senha. A página lista o nome, o curso, a classe, a nota e a data de cada resultado. Os registos antigos sem curso ou classe apresentam um travessão nesses campos.

A conta está configurada em `admin-credencial.json`, que guarda a senha sob a forma de um hash com salt. Mantém esse ficheiro privado ao transferir o projecto. Para substituir a credencial, envia um objecto JSON com os campos `email` e `senha` pela entrada padrão de `node servidor-local.cjs --configurar-admin`. Usa HTTPS quando disponibilizares a área administrativa fora do teu computador.
