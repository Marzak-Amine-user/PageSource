FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home reader && mkdir /srv/private && chown reader /srv/private
COPY main.py local_ai.py server.py ./
COPY cours/ cours/
COPY web/ web/
USER reader
EXPOSE 8000
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
