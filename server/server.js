const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs");
const Database = require("better-sqlite3");

const db = new Database("./db/data.db");
const query = `
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY,
  original_name TEXT NOT NULL,
  filename TEXT NOT NULL,
  size INTEGER,
  mimetype TEXT,
  created_at TEXT
  )
`;

try {
  db.exec(query);
  console.log("Tabla images lista");
} catch (err) {
  console.error("Error al crear la tabla:", err.message);
}

const app = express();
const port = process.env.PORT || 3000;
app.use("/files", express.static("images"));

// Ensure uploads folder exists
const uploadsDir = path.join(__dirname, "images");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

//setting storage engine
const storageEngine = multer.diskStorage({
  destination: path.join(__dirname, "images"),
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}--${file.originalname}`);
  },
});

//initialize multer
const upload = multer({
  storage: storageEngine,
  limits: { fileSize: 5000000 },
  fileFilter: (req, file, cb) => {
    checkFileType(file, cb);
  },
});

//creando rutas
app.get("/", (req, res) => {
  res.json({ message: "server active" });
});

app.get("/api/images", (req, res) => {
  //get all images form db
  const queryAllImages = `SELECT * FROM images`;
  const images = db.prepare(queryAllImages).all();

  try {
    res.status(200).json({
      images: images,
    });
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});

app.post("/api/images", upload.single("image"), (req, res) => {
  if (req.file) {
    console.log(req.file);
    const queryInsertImage = `INSERT INTO images (filename, original_name, size, mimetype, created_at) VALUES (?,?, ?,?,?)`;
    const insertImage = db.prepare(queryInsertImage);
    const fileName = req.file.filename;
    const fileUrl = `http://localhost:${port}/files/${req.file.filename}`;

    const info = insertImage.run(
      req.file.filename,
      req.file.originalname,
      req.file.size,
      req.file.mimetype,
      `${Date.now()}`,
    );
    res.status(200).json({
      id: info.lastInsertRowid,
      message: `file uploaded successfully: ${fileName}`,
      url: fileUrl,
    });
  } else {
    res.status(400).send("please upload a valid image");
  }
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

//check files
const checkFileType = function (file, cb) {
  //allowed file extensions   eb
  const fileType = /jpeg|jpg|png|gif|svg/;

  //check extension type
  const extName = fileType.test(path.extname(file.originalname).toLowerCase());

  const mimeType = fileType.test(file.mimetype);

  if (mimeType && extName) {
    return cb(null, true);
  } else {
    cb(
      `Error: You can only upload Images:
        mimeType=>${mimeType},
        extName=>${extName},
       `,
    );
  }
};
