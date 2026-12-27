const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs");
const Database = require("better-sqlite3");

// validation => uploads and db  folder exists
const dbDir = path.join(__dirname, "db");
const uploadsDir = path.join(__dirname, "images");
fs.mkdirSync(dbDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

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
const registerQuery = `
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY,
    action TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status_code INTEGER,
    target_id INTEGER,
    filename TEXT,
    ip TEXT,
    duration_ms INTEGER,
    details TEXT,
    created_at TEXT NOT NULL
  )
`;

try {
  db.exec(registerQuery);
  db.exec(query);
  console.log("Tabla images lista");
} catch (err) {
  console.error("Error al crear la tabla:", err.message);
}

const insertAuditLog = db.prepare(`
  INSERT INTO audit_logs (
    action, method, path, status_code, target_id, filename, ip, duration_ms, details, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const app = express();
const port = process.env.PORT || 3000;

// midleware to serve a static folder
app.use(
  "/images",
  express.static(uploadsDir, {
    maxAge: "1y",
    index: false,
  }),
);

//midleware to set register actions
app.use((req, res, next) => {
  const start = Date.now();

  res.on("finish", () => {
    // Opcional: evitar llenar la tabla con /healt o archivos estáticos
    if (req.path === "/healt" || req.path.startsWith("/images/")) {
      return;
    }

    const durationMs = Date.now() - start;
    const extra = res.locals.audit || {};

    try {
      insertAuditLog.run(
        extra.action || "http_request",
        req.method,
        req.originalUrl,
        res.statusCode,
        extra.targetId ?? null,
        extra.filename ?? null,
        req.ip || req.socket.remoteAddress || null,
        durationMs,
        extra.details ? JSON.stringify(extra.details) : null,
        new Date().toISOString(),
      );
    } catch (err) {
      console.error("Error guardando audit_log:", err.message);
    }
  });

  next();
});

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

app.get("/api/uploads", (req, res) => {
  try {
    const baseUrl = getBaseUrl(req);

    const rows = db
      .prepare("SELECT filename FROM images ORDER BY id DESC")
      .all();

    const uploads = rows.map(
      (row) => `${baseUrl}/images/${encodeURIComponent(row.filename)}`,
    );

    res.json({
      count: uploads.length,
      uploads,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/audit-logs", (req, res) => {
  try {
    const logs = db
      .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100")
      .all();
    res.json({ count: logs.length, logs });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/images", upload.single("image"), (req, res) => {
  if (req.file) {
    console.log(req.file);
    const queryInsertImage = `INSERT INTO images (filename, original_name, size, mimetype, created_at) VALUES (?,?, ?,?,?)`;
    const insertImage = db.prepare(queryInsertImage);
    const fileName = req.file.filename;
    const baseUrl = getBaseUrl(req);
    const fileUrl = `${baseUrl}/images/${encodeURIComponent(req.file.filename)}`;

    const info = insertImage.run(
      req.file.filename,
      req.file.originalname,
      req.file.size,
      req.file.mimetype,
      `${Date.now()}`,
    );

    res.locals.audit = {
      action: "image_uploaded",
      targetId: Number(info.lastInsertRowid),
      filename: req.file.filename,
      details: { size: req.file.size, mimetype: req.file.mimetype },
    };

    res.status(200).json({
      id: info.lastInsertRowid,
      message: `file uploaded successfully: ${fileName}`,
      url: fileUrl,
    });
  } else {
    res.status(400).send("please upload a valid image");
  }
});

app.delete("/api/images/:id", async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    res.locals.audit = {
      action: "image_delete_rejected",
      details: { reason: "invalid_id", rawId: req.params.id },
    };
    return res.status(400).json({ message: "ID invalido" });
  }

  const image = db
    .prepare("SELECT id, filename, original_name FROM images WHERE id = ?")
    .get(id);

  if (!image) {
    res.locals.audit = {
      action: "image_delete_not_found",
      targetId: id,
    };
    return res.status(404).json({ message: "Imagen no encontrada" });
  }

  // Asegura que el archivo quede dentro de uploadsDir
  const safeName = path.basename(image.filename);
  const filePath = path.resolve(uploadsDir, safeName);
  const resolvedUploadsDir = path.resolve(uploadsDir) + path.sep;

  if (!filePath.startsWith(resolvedUploadsDir)) {
    return res.status(400).json({ message: "Ruta de archivo no permitida" });
  }

  let deletedFromDisk = false;

  try {
    await fs.promises.unlink(filePath);
    deletedFromDisk = true;
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.error("Error borrando archivo:", err);
      res.locals.audit = {
        action: "image_delete_error",
        targetId: image.id,
        filename: image.filename,
        details: { code: err.code, message: err.message },
      };
      return res
        .status(500)
        .json({ message: "No se pudo borrar el archivo en disco" });
    }
  }

  const info = db.prepare("DELETE FROM images WHERE id = ?").run(id);

  res.locals.audit = {
    action: "image_deleted",
    targetId: image.id,
    filename: image.filename,
    details: {
      deletedFromDisk,
      deletedRows: info.changes,
      originalName: image.original_name,
    },
  };

  return res.status(200).json({
    deleted: info.changes > 0,
    id: image.id,
    filename: image.filename,
    deletedFromDisk,
  });
});

app.get("/healt", (req, res) => {
  res
    .type("text/plain; charset=utf-8")
    .send("servidor esta activo y funcionando al 100% 🟢");
});

app.use((req, res) => {
  res.send("<h1>404 not found</h1>");
});

//start server in port 3000
app.listen(port, () => {
  console.log(`servider iniciado y escuhando el puerto ${port}...`);
});

//check files
const checkFileType = function (file, cb) {
  const allowedExt = /\.(jpe?g|png|gif|svg|webp)$/i;
  const allowedMime = /^image\/(jpeg|png|gif|svg\+xml|webp)$/i;

  const extName = allowedExt.test(
    path.extname(file.originalname).toLowerCase(),
  );
  const mimeType = allowedMime.test(file.mimetype);

  if (extName && mimeType) {
    return cb(null, true);
  }

  cb(
    new Error(
      `Error: You can only upload Images (mimeType=${file.mimetype}, extName=${extName})`,
    ),
  );
};

function getBaseUrl(req) {
  return (
    process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "") ||
    `${req.protocol}://${req.get("host")}`
  );
}
