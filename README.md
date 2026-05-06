# CycleCheck

Demo: https://rafaelxim.github.io/CycleCheck/

## Português

CycleCheck é um aplicativo web para avaliar postura de ciclistas em imagens.

O app permite enviar uma imagem lateral do ciclista, executa a detecção de pose no navegador com TensorFlow.js e mostra uma avaliação simples da postura com sobreposição de pontos, cores e pontuação.

### Recursos

- Envio de imagem
- Detecção de pose no navegador
- Sobreposição de keypoints e linhas do corpo
- Pontuação baseada em ângulos
- Resultados em pt-BR

### Exemplo

![Exemplo 1](./src/assets/sampleimg.png)
![Exemplo 2](./src/assets/sampleresults.png)

### Stack

- Vite
- JavaScript
- TensorFlow.js
- TensorFlow pose-detection
- Web Worker para inferência

### Requisitos

- Node.js `22`

### Como executar

```bash
npm install
npm run dev
```

### Build

```bash
npm run build
```

### Observações

- O app foi pensado para uma postura lateral fixa de ciclista.

## English

CycleCheck is a web app for assessing cyclist posture from images.

The app accepts a side-view cyclist image, runs pose detection in the browser with TensorFlow.js, and shows a simple posture assessment with an overlay, color cues, and a score.

### Features

- Image upload
- Browser-based pose detection
- Body keypoint and skeleton overlay
- Angle-based scoring
- pt-BR UI

### Sample Images

![Example 1](./src/assets/sampleimg.png)
![Example 2](./src/assets/sampleresults.png)

### Stack

- Vite
- Vanilla JavaScript
- TensorFlow.js
- TensorFlow pose-detection
- Web Worker for inference

### Requirements

- Node.js `22`

### Run

```bash
npm install
npm run dev
```

### Build

```bash
npm run build
```

### Notes

- The app is tuned for a fixed side-view cyclist posture.
