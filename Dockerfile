FROM node:20-slim
RUN apt-get update && apt-get install -y ffmpeg python3 python3-pip curl git && rm -rf /var/lib/apt/lists/*
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod +x /usr/local/bin/yt-dlp
RUN pip3 install --break-system-packages bgutil-ytdlp-pot-provider
RUN git clone --depth 1 https://github.com/Brainicism/bgutil-ytdlp-pot-provider /opt/bgutil && cd /opt/bgutil/server && npm install && npx tsc
WORKDIR /app
COPY server.js .
RUN mkdir -p /tmp/files && chmod 777 /tmp/files
EXPOSE 7860
CMD ["sh","-c","node /opt/bgutil/server/build/main.js & node server.js"]
