const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs");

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
  res.send("hola server");
});

app.post("/api/images", upload.single("image"), (req, res) => {
  if (req.file) {
    const fileName = req.file.filename;
    const fileUrl = `http://localhost:${port}/files/${req.file.filename}`;
    res.status(200).json({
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
