from fastapi import FastAPI

app = FastAPI()

@app.get('/')
def read_root():
    return {'MAEK': 'Context Engine Online'}
