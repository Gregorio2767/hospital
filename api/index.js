const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const app = express();

app.use(express.json());
app.use(cors());

app.use(express.static(path.join(__dirname, "../frontend")));

const DB_FILE = path.join(__dirname, "db.json");

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    return {
      usuarios: [],
      pacientes: [],
      triagens: [],
      consultas: [],
      estoque: []
    };
  }

  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  return {
    ...db,
    estoque: Array.isArray(db.estoque) ? db.estoque : [],
    consultas: Array.isArray(db.consultas) ? db.consultas : []
  };
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function cpfValido(cpf) {
  const digitos = String(cpf || "").replace(/\D/g, "");
  if (!/^\d{11}$/.test(digitos) || /^(\d)\1{10}$/.test(digitos)) {
    return false;
  }

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += Number(digitos[i]) * (10 - i);
  let digito = (soma * 10) % 11;
  if (digito === 10) digito = 0;
  if (digito !== Number(digitos[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += Number(digitos[i]) * (11 - i);
  digito = (soma * 10) % 11;
  if (digito === 10) digito = 0;
  return digito === Number(digitos[10]);
}

// LOGIN
app.post("/login", (req, res) => {
  const db = readDB();

  const user = db.usuarios.find(u =>
    u.usuario === req.body.usuario &&
    u.senha === req.body.senha
  );

  if (!user) {
    return res.status(401).json({
      erro: "Login inválido"
    });
  }

  res.json(user);
});

// ATENDIMENTO
app.post("/atendimento", (req, res) => {
  const db = readDB();
  const { nome, cpf, tipo, ...dadosComplementares } = req.body;

  if (!String(nome || "").trim() || !String(cpf || "").trim()) {
    return res.status(400).json({
      mensagem: "Nome e CPF são obrigatórios."
    });
  }

  if (!cpfValido(cpf)) {
    return res.status(400).json({ mensagem: "CPF inválido. Informe um CPF válido." });
  }

  const cpfNormalizado = String(cpf).replace(/\D/g, "");
  const pacienteExistente = db.pacientes.find(p =>
    String(p.cpf || "").replace(/\D/g, "") === cpfNormalizado
  );

  if (pacienteExistente) {
    return res.json({
      sucesso: true,
      mensagem: "Paciente já cadastrado. Prosseguindo para a triagem.",
      paciente: pacienteExistente
    });
  }

  const paciente = {
    id: String(Date.now()),
    nome: String(nome || "").trim(),
    cpf: cpfNormalizado,
    tipo: tipo || "Particular",
    ...dadosComplementares,
    status: "triagem",
    createdAt: new Date().toISOString()
  };

  db.pacientes.push(paciente);
  writeDB(db);

  res.json(paciente);
});

// TRIAGEM
app.post("/triagem", (req, res) => {
  const db = readDB();
  const dados = req.body;

  let risco = dados.risco;

  if (Number(dados.temperatura) >= 39) {
    risco = "vermelho";
  } else if (Number(dados.temperatura) >= 38) {
    risco = "amarelo";
  } else if (!risco) {
    risco = "verde";
  }

  const cpf = String(dados.cpf || "").replace(/\D/g, "");
  const paciente = db.pacientes.find(item =>
    (dados.pacienteId && String(item.id) === String(dados.pacienteId)) ||
    (cpf && String(item.cpf || "").replace(/\D/g, "") === cpf)
  );

  const triagem = {
    ...dados,
    id: String(Date.now()),
    pacienteId: paciente ? paciente.id : (dados.pacienteId || null),
    nome: paciente ? paciente.nome : dados.nome,
    sintoma: dados.sintoma || dados.sintomas,
    temperatura: dados.temperatura,
    alergia: dados.alergia,
    observacao: dados.observacao,
    risco,
    status: "aguardando_medico",
    createdAt: new Date().toISOString()
  };

  db.triagens.push(triagem);
  writeDB(db);

  res.json(triagem);
});

// LISTAR TRIAGENS
app.get("/triagens", (req, res) => {
  const db = readDB();
  const fila = db.triagens.filter(triagem =>
    !["alta", "finalizado"].includes(
      String(triagem.status || "").toLowerCase()
    )
  );
  res.json(fila);
});

app.patch("/triagens/:id/desfecho", (req, res) => {
  const status = String(req.body.status || "").toLowerCase();
  if (!["alta", "internado"].includes(status)) {
    return res.status(400).json({
      mensagem: "O destino deve ser alta ou internado."
    });
  }

  const db = readDB();
  const triagem = db.triagens.find(item =>
    String(item.id) === String(req.params.id)
  );

  if (!triagem) {
    return res.status(404).json({ mensagem: "Triagem não encontrada." });
  }

  triagem.status = status;
  triagem.dataDesfecho = new Date().toISOString();

  const paciente = db.pacientes.find(item =>
    String(item.id) === String(triagem.pacienteId)
  );
  if (paciente) {
    paciente.status = status;
  }

  writeDB(db);
  res.json({
    sucesso: true,
    mensagem: status === "alta"
      ? "Paciente recebeu alta."
      : "Paciente internado e mantido na área médica.",
    triagem
  });
});

app.get("/lista-medicacoes", (req, res) => {
  const db = readDB();
  const medicamentosNoEstoque = db.estoque
    .filter(med => Number(med.quantidade) > 0 && med.nome)
    .map(med => String(med.nome));
  const medicamentosPadrao = [
    "Dipirona",
    "Paracetamol",
    "Ibuprofeno",
    "Amoxicilina",
    "Azitromicina",
    "Loratadina",
    "Omeprazol",
    "Buscopan",
    "Dramin",
    "Soro fisiológico"
  ];
  const medicamentos = [...new Set([...medicamentosPadrao, ...medicamentosNoEstoque])];

  res.json(medicamentos);
});

// ESTOQUE
app.get("/estoque", (req, res) => {
  const db = readDB();
  res.json(db.estoque);
});

app.post("/estoque", (req, res) => {
  const nome = String(req.body.nome || "").trim();
  const quantidade = Number(req.body.quantidade);

  if (!nome || !Number.isInteger(quantidade) || quantidade <= 0) {
    return res.status(400).json({
      erro: "Informe o nome do medicamento e uma quantidade inteira maior que zero."
    });
  }

  const db = readDB();
  const existente = db.estoque.find(med =>
    String(med.nome || "").trim().toLowerCase() === nome.toLowerCase()
  );

  if (existente) {
    return res.status(409).json({
      erro: "Esse medicamento já está cadastrado. Use a opção de reposição."
    });
  }

  const medicamento = {
    id: Date.now(),
    nome,
    quantidade,
    unidade: String(req.body.unidade || "unidades"),
    categoria: String(req.body.categoria || "Geral")
  };

  db.estoque.push(medicamento);
  writeDB(db);

  res.status(201).json({
    mensagem: "Medicamento cadastrado no estoque.",
    medicamento
  });
});

app.patch("/estoque/:id", (req, res) => {
  const delta = Number(req.body.quantidade);

  if (!Number.isInteger(delta)) {
    return res.status(400).json({
      mensagem: "Informe uma quantidade inteira para atualizar o estoque."
    });
  }

  const db = readDB();
  const medicamento = db.estoque.find(med =>
    String(med.id) === String(req.params.id)
  );

  if (!medicamento) {
    return res.status(404).json({ mensagem: "Medicamento não encontrado." });
  }

  const quantidadeAtual = Number(medicamento.quantidade);
  const novaQuantidade = quantidadeAtual + delta;

  if (!Number.isInteger(quantidadeAtual) || novaQuantidade < 0) {
    return res.status(409).json({
      mensagem: "A quantidade solicitada é maior que o estoque disponível."
    });
  }

  medicamento.quantidade = novaQuantidade;
  writeDB(db);
  res.json({ mensagem: "Estoque atualizado.", medicamento });
});

app.delete("/estoque/:id", (req, res) => {
  const db = readDB();
  const index = db.estoque.findIndex(med =>
    String(med.id) === String(req.params.id)
  );

  if (index === -1) {
    return res.status(404).json({ mensagem: "Medicamento não encontrado." });
  }

  const [medicamento] = db.estoque.splice(index, 1);
  writeDB(db);
  res.json({ mensagem: "Medicamento removido do estoque.", medicamento });
});

// CONSULTA
app.post("/consulta", (req, res) => {
  const db = readDB();
  const paciente = String(req.body.paciente || "").trim();
  const medicacao = String(req.body.medicacao || "").trim();

  if (!paciente || !medicacao) {
    return res.status(400).json({
      mensagem: "Paciente e medicação são obrigatórios."
    });
  }

  let medicamentoEstoque = null;
  if (medicacao.toLowerCase() !== "nenhum") {
    medicamentoEstoque = db.estoque.find(med =>
      String(med.nome || "").trim().toLowerCase() === medicacao.toLowerCase()
    );

    if (!medicamentoEstoque) {
      return res.status(404).json({
        mensagem: "Medicamento não cadastrado no estoque. Cadastre-o antes de prescrever."
      });
    }

    if (!Number.isInteger(Number(medicamentoEstoque.quantidade)) ||
        Number(medicamentoEstoque.quantidade) < 1) {
      return res.status(409).json({
        mensagem: `Estoque insuficiente para ${medicamentoEstoque.nome}.`
      });
    }

    medicamentoEstoque.quantidade = Number(medicamentoEstoque.quantidade) - 1;
  }

  const consulta = {
    id: Date.now(),
    paciente,
    triagemId: req.body.triagemId || req.body.idTriagem,
    diagnostico: req.body.diagnostico,
    medicacao,
    obs: req.body.obs,
    createdAt: new Date()
  };

  db.consultas.push(consulta);

  const triagemId = req.body.triagemId || req.body.idTriagem;
  const triagem = db.triagens.find(item =>
    triagemId && String(item.id) === String(triagemId)
  );

  if (triagem) {
    triagem.status = "aguardando_desfecho";
  }

  writeDB(db);

  res.status(201).json({
    mensagem: "Consulta salva com sucesso.",
    consulta,
    estoque: medicamentoEstoque
  });
});

// MEDICAÇÕES
app.get("/medicacoes", (req, res) => {
  const db = readDB();
  res.json(db.consultas);
});

// START
module.exports = app;
