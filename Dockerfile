FROM node:20-slim
RUN apt-get update && apt-get install -y ffmpeg python3 curl && rm -rf /var/lib/apt/lists/*
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod +x /usr/local/bin/yt-dlp
WORKDIR /app
COPY server.js .
RUN mkdir -p /tmp/files && chmod 777 /tmp/files
EXPOSE 7860
CMD ["node","server.js"]
