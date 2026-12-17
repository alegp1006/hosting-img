import express from "express";

const app = express();
const port = 3000;

//creando rutas
app.get("/", (req, res) => {
  res.send("hola server");
});

app.get("/healt", (req, res) => {
  res
    .type("text/plain; charset=utf-8")
    .send("servidor esta activo y funcionando al 100% 🟢");
});

//start server in port 3000
app.listen(3000, () => {
  console.log(`servider iniciado y escuhando el puerto ${port}...`);
});
