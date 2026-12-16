FROM node:22-slim
RUN apt-get update && apt-get install -y ffmpeg python3 python3-pip git && rm -rf /var/lib/apt/lists/*
# yt-dlp por pip (no el binario suelto): asi si carga el plugin bgutil
# que genera el PO token, y [default,deno] trae el solver JS que
# YouTube exige. Con el binario el plugin de pip nunca se cargaba.
RUN pip3 install --break-system-packages --no-cache-dir -U "yt-dlp[default,deno]" "bgutil-ytdlp-pot-provider==2.0.2"
RUN git clone --depth 1 --single-branch --branch 2.0.2 https://github.com/Brainicism/bgutil-ytdlp-pot-provider /opt/bgutil && cd /opt/bgutil/server && npm ci && npx tsc
WORKDIR /app
COPY server.js .
RUN mkdir -p /tmp/files && chmod 777 /tmp/files
EXPOSE 7860
CMD ["sh","-c","node /opt/bgutil/server/build/main.js & node server.js"]
