# One image for the API and the worker. The dev package is left out on purpose.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv/app
COPY pyproject.toml constraints.txt ./
RUN python -c "import tomllib; print(*tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies'], sep='\n')" > requirements.txt \
  && pip install --no-cache-dir -r requirements.txt -c constraints.txt
COPY izip_engine izip_engine
COPY marketing marketing
COPY api api
COPY worker worker
USER 10001
EXPOSE 8000
CMD ["uvicorn", "--factory", "api.main:app_from_env", "--host", "0.0.0.0", "--port", "8000"]
