# Team Duck SHOUT para iPad

Protótipo autónomo para iPadOS 17 ou posterior, com até seis canais. Compila em Xcode depois de executar `xcodegen generate` nesta pasta.

## Instalar num iPad de teste

Abre `TeamDuckSHOUT.xcodeproj` no Xcode, escolhe a tua equipa em **Signing & Capabilities** e seleciona o iPad físico como destino. Clica em **Run**. Para distribuição por TestFlight, é preciso configurar um registo no App Store Connect e assinar o ficheiro com uma equipa Apple Developer autorizada.

## Teste USB

1. Liga a WING à porta USB-C do iPad Pro com um cabo USB-B para USB-C de dados. Na WING, encaminha seis sinais independentes para as primeiras seis saídas de USB Audio. Experimenta primeiro a configuração USB 8×8.
2. Em **Identificar entradas**, confirma o nome da interface e o número de entradas. Seleciona as entradas 1 a 6 e dá um nome a cada canal.
3. Carrega em **Iniciar**, autoriza o acesso ao microfone e ao reconhecimento de fala. Testa cada entrada individualmente, depois duas pessoas em simultâneo. Confirma os medidores, o texto, os alertas e a exportação depois de parar.
4. Se a DM7 não disponibilizar as entradas via USB direto, encaminha os sinais por saídas físicas para uma interface de áudio USB compatível com iPadOS.

Esta fase usa reconhecimento de voz local em português ou inglês. A tradução entre idiomas, o salvamento persistente e a captação contínua após o motor de voz terminar uma sessão ficam por implementar. A disponibilidade do reconhecimento local e de vários canais simultâneos depende de teste físico.
