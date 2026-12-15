# Team Duck Technical · Calendar Bridge (pré-visualização macOS)

Conector nativo **beta**, independente da instalação web atual. Usa EventKit para enumerar os calendários existentes de todas as contas configuradas no Mac e CalDAV privado para comunicar apenas com a área do técnico autenticado. Não exige login no iCloud, Gmail ou Outlook; utiliza a autorização de Calendários do sistema.

## Primeira ligação
1. Instalar o conector de teste, depois abrir Team Duck Technical → Ligar agenda → criar associação Mac. Usar as credenciais CalDAV geradas na configuração manual. Quando a ligação de configuração nativa for disponibilizada, pode abrir diretamente o conector com o perfil de configuração único e temporário.
2. Autorizar Calendários no Mac. Só é consultado o calendário selecionado para cada artista, embora o sistema peça permissão geral.
3. Escolher artista e calendário original, incluindo calendário partilhado. Selecionar intervalo (por defeito, dois anos para trás e três para a frente).
4. Comparar. Associar datas coincidentes e importar em falta. Datas potencialmente duplicadas ficam por rever. A importação não modifica o calendário original.
5. Depois da primeira comparação/importação, ativar a atualização automática para a Team Duck (conector aberto). Novas datas e mudanças não conflituosas no calendário original chegam à Team Duck. Alterações na Team Duck ficam pendentes de confirmação individual antes de escrever no calendário original.

## Salvaguardas
- Não elimina/move eventos, nem cancela trabalhos automaticamente.
- Associações e credenciais são mantidas no Mac (credenciais no Porta-chaves).
- Datas originais em conflito, ausentes ou com múltiplas correspondências não são apagadas nem sobrescritas silenciosamente.
- Os calendários apenas de leitura são importáveis; não são alterados.
- Eventos recorrentes podem ser importados como ocorrências do intervalo, mas nunca alterados automaticamente no calendário original.
- As mensagens, ficheiros, cachês, faturação, notas e participantes dos eventos não são enviados. Só datas/horas, localização e identificadores técnicos de ligação. As escritas na origem mantêm os restantes campos e são confirmadas individualmente.
- A ligação entre uma agenda original e um artista é única neste Mac. Se for preciso escolher outra, desassociar: só remove a correspondência local. Nenhuma data é apagada. Rever possíveis coincidências antes de voltar a importar.
- Não se pretende sincronização instantânea quando o Mac estiver desligado, o conector fechado ou houver indisponibilidade da rede. Não é um backup independente dos serviços de calendário.

## Compilação/testes
`bash native-calendar-bridge/build.sh` num Mac com Xcode. Compila uma versão universal (Apple Silicon e Intel, macOS 13+) e executa testes do motor de comparação e CalDAV. Pacote de teste com assinatura ad hoc; não é uma distribuição notarizada. A autorização e o comportamento real de calendários partilhados têm de ser validados num Mac antes da disponibilização geral. Usar inicialmente um calendário de teste; nunca testar diretamente por alteração de uma agenda partilhada de trabalho.
