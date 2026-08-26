FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv \
    libglib2.0-0 libgl1 \
    fonts-wqy-zenhei \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY engine/requirements.txt engine/requirements.txt
RUN pip3 install --break-system-packages --no-cache-dir -r engine/requirements.txt

COPY . .
RUN python3 engine/generate_fixtures.py || true

ENV NODE_ENV=production
EXPOSE 8080
CMD ["npm", "run", "dev"]
