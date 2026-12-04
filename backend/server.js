
const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

const FRONTEND_DIR = path.join(__dirname, "../frontend");
const DB_FILE = path.join(__dirname, "db.json");

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Disponibiliza HTML, CSS, JavaScript e imagens do frontend.
app.use(express.static(FRONTEND_DIR));

// Estrutura inicial do banco de dados.
function bancoVazio() {
  return {
    usuarios: [],
    pacientes: [],
    triagens: [],
    consultas: [],
    estoque: []
  };
}

// Lê o banco de dados.
function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(
        DB_FILE,
        JSON.stringify(bancoVazio(), null, 2),
        "utf8"
      );
    }

    const conteudo = fs.readFileSync(DB_FILE, "utf8").trim();

    if (!conteudo) {
      return bancoVazio();
    }

    const db = JSON.parse(conteudo);
    const inicial = bancoVazio();

    return {
      ...inicial,
      ...db,
      usuarios: Array.isArray(db.usuarios) ? db.usuarios : [],
      pacientes: Array.isArray(db.pacientes) ? db.pacientes : [],
      triagens: Array.isArray(db.triagens) ? db.triagens : [],
      consultas: Array.isArray(db.consultas) ? db.consultas : [],
      estoque: Array.isArray(db.estoque) ? db.estoque : []
    };
  } catch (erro) {
    console.error("Erro ao ler db.json:", erro.message);
    throw new Error("Não foi possível ler o banco de dados.");
  }
}

// Grava os dados no banco.
function writeDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

// Gera identificadores simples.
function gerarId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cpfValido(cpf) {
  const somenteDigitos = String(cpf || "").replace(/\D/g, "");

  if (!/^\d{11}$/.test(somenteDigitos) ||
      /^(\d)\1{10}$/.test(somenteDigitos)) {
    return false;
  }

  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += Number(somenteDigitos[i]) * (10 - i);
  }
  let digito = (soma * 10) % 11;
  if (digito === 10) digito = 0;
  if (digito !== Number(somenteDigitos[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += Number(somenteDigitos[i]) * (11 - i);
  }
  digito = (soma * 10) % 11;
  if (digito === 10) digito = 0;
  return digito === Number(somenteDigitos[10]);
}

// Normaliza a prioridade da triagem.
function calcularRisco(dados) {
  const sintomas = (
    Array.isArray(dados.sintomas)
      ? dados.sintomas
      : String(dados.sintomas || dados.sintoma || "").split(/[,\n;]+/)
  ).map(s => String(s).toLowerCase().trim()).filter(Boolean);

  const temperatura = Number(dados.temperatura ?? dados.temp ?? 0);

  const graves = [
    "infarto",
    "avc",
    "convulsao",
    "hemorragia",
    "falta_ar_grave"
  ];

  const moderados = [
    "febre",
    "vomito",
    "diarreia",
    "falta_ar_moderada"
  ];

  if (
    temperatura >= 39 ||
    sintomas.some(s => graves.includes(s))
  ) {
    return "vermelho";
  }

  if (
    temperatura >= 38 ||
    sintomas.some(s => moderados.includes(s))
  ) {
    return "amarelo";
  }

  return "verde";
}

// Página inicial.
app.get("/", (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "index.html"));
});

// Verifica se o servidor está funcionando.
app.get("/api/status", (req, res) => {
  res.json({
    funcionando: true,
    mensagem: "Servidor do Hospital Inova Saúde funcionando."
  });
});

// LOGIN.
app.post("/login", (req, res) => {
  try {
    const { usuario, senha } = req.body;

    if (!usuario || !senha) {
      return res.status(400).json({
        mensagem: "Informe usuário e senha."
      });
    }

    const db = readDB();

    const encontrado = db.usuarios.find(u =>
      String(u.usuario ?? u.username ?? "") === String(usuario) &&
      String(u.senha ?? u.password ?? "") === String(senha)
    );

    if (!encontrado) {
      return res.status(401).json({
        mensagem: "Usuário ou senha inválidos."
      });
    }

    res.json({
      sucesso: true,
      mensagem: "Login realizado.",
      tipo: encontrado.tipo || encontrado.perfil || "atendimento"
    });
  } catch (erro) {
    console.error("Erro no login:", erro.message);
    res.status(500).json({ mensagem: "Erro interno no login." });
  }
});

// CADASTRO DE ATENDIMENTO.
app.post("/atendimento", (req, res) => {
  try {
    const { nome, cpf, tipo, ...dadosComplementares } = req.body;

    if (!nome || !cpf) {
      return res.status(400).json({ mensagem: "Nome e CPF são obrigatórios." });
    }

    if (!cpfValido(cpf)) {
      return res.status(400).json({ mensagem: "CPF inválido. Informe um CPF válido." });
    }

    const db = readDB();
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
      id: gerarId(),
      nome: String(nome).trim(),
      cpf: cpfNormalizado,
      tipo: tipo || "Particular",
      ...dadosComplementares,
      status: "triagem",
      dataCadastro: new Date().toISOString()
    };

    db.pacientes.push(paciente);
    writeDB(db);

    res.status(201).json({
      sucesso: true,
      mensagem: "Paciente cadastrado com sucesso.",
      paciente
    });
  } catch (erro) {
    console.error("Erro no atendimento:", erro.message);
    res.status(500).json({ mensagem: "Erro ao cadastrar paciente." });
  }
});

// REGISTRO DE TRIAGEM.
app.post("/triagem", (req, res) => {
  try {
    const db = readDB();
    const dados = req.body;

    const nome = dados.nome ||
      dados.paciente ||
      dados.nomePaciente ||
      "";

    const cpf = dados.cpf || "";

    // Localiza o paciente já cadastrado, se houver.
    const pacienteCadastrado = db.pacientes.find(p =>
      (dados.pacienteId && String(p.id) === String(dados.pacienteId)) ||
      (cpf && String(p.cpf) === String(cpf)) ||
      (nome && p.nome.toLowerCase() === String(nome).toLowerCase())
    );

    const triagem = {
      ...dados,
      id: gerarId(),
      pacienteId: pacienteCadastrado?.id || dados.pacienteId || null,
      nome: pacienteCadastrado?.nome || nome ||
        (typeof dados.paciente === "string" ? dados.paciente : "") ||
        dados.paciente?.nome || "Paciente sem nome",
      temperatura: Number(dados.temperatura ?? dados.temp ?? 0),
      risco: dados.risco || calcularRisco(dados),
      dataTriagem: new Date().toISOString(),
      status: "aguardando"
    };

    db.triagens.push(triagem);
    writeDB(db);

    res.status(201).json({
      sucesso: true,
      mensagem: "Triagem registrada com sucesso.",
      triagem
    });
  } catch (erro) {
    console.error("Erro na triagem:", erro.message);
    res.status(500).json({ mensagem: "Erro ao registrar triagem." });
  }
});

// LISTAGEM DE TRIAGENS.
app.get("/triagens", (req, res) => {
  try {
    const db = readDB();

    // Internados permanecem na área médica; altas e consultas encerradas saem da fila.
    const fila = db.triagens.filter(t =>
      !["alta", "finalizado"].includes(
        String(t.status || "").toLowerCase()
      )
    ).sort((a, b) => {
      const peso = { vermelho: 0, amarelo: 1, verde: 2 };
      const riscoA = peso[String(a.risco || "verde").toLowerCase()] ?? 2;
      const riscoB = peso[String(b.risco || "verde").toLowerCase()] ?? 2;

      if (riscoA !== riscoB) return riscoA - riscoB;

      const dataA = new Date(a.dataTriagem || a.createdAt || 0).getTime();
      const dataB = new Date(b.dataTriagem || b.createdAt || 0).getTime();
      return dataA - dataB;
    });

    res.json(fila);
  } catch (erro) {
    console.error("Erro ao listar triagens:", erro.message);
    res.status(500).json({
      mensagem: "Erro ao carregar as triagens."
    });
  }
});

// DEFINE O DESTINO DO PACIENTE APÓS A CONSULTA.
app.patch("/triagens/:id/desfecho", (req, res) => {
  try {
    const status = String(req.body.status || "").toLowerCase();
    if (!["alta", "internado"].includes(status)) {
      return res.status(400).json({
        mensagem: "O destino deve ser alta ou internado."
      });
    }

    const db = readDB();
    const triagem = db.triagens.find(t =>
      String(t.id) === String(req.params.id)
    );

    if (!triagem) {
      return res.status(404).json({ mensagem: "Triagem não encontrada." });
    }

    triagem.status = status;
    triagem.dataDesfecho = new Date().toISOString();

    const paciente = db.pacientes.find(p =>
      String(p.id) === String(triagem.pacienteId)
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
  } catch (erro) {
    console.error("Erro ao definir destino do paciente:", erro.message);
    res.status(500).json({ mensagem: "Erro ao atualizar o destino do paciente." });
  }
});

// MEDICAMENTOS DISPONÍVEIS NO ESTOQUE.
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
  res.json([...new Set([...medicamentosPadrao, ...medicamentosNoEstoque])]);
});

app.get("/medicacoes", (req, res) => {
  const db = readDB();
  res.json(db.consultas);
});

// ESTOQUE.
app.get("/estoque", (req, res) => {
  try {
    const db = readDB();
    res.json(db.estoque);
  } catch (erro) {
    console.error("Erro ao listar estoque:", erro.message);
    res.status(500).json({ mensagem: "Erro ao carregar estoque." });
  }
});

app.post("/estoque", (req, res) => {
  try {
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
      id: gerarId(),
      nome,
      quantidade,
      unidade: String(req.body.unidade || "unidades"),
      categoria: String(req.body.categoria || "Geral")
    };

    db.estoque.push(medicamento);
    writeDB(db);
    res.status(201).json({ mensagem: "Medicamento cadastrado no estoque.", medicamento });
  } catch (erro) {
    console.error("Erro ao cadastrar medicamento:", erro.message);
    res.status(500).json({ mensagem: "Erro ao cadastrar medicamento." });
  }
});

app.patch("/estoque/:id", (req, res) => {
  try {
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
  } catch (erro) {
    console.error("Erro ao atualizar estoque:", erro.message);
    res.status(500).json({ mensagem: "Erro ao atualizar estoque." });
  }
});

app.delete("/estoque/:id", (req, res) => {
  try {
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
  } catch (erro) {
    console.error("Erro ao remover medicamento:", erro.message);
    res.status(500).json({ mensagem: "Erro ao remover medicamento." });
  }
});

// REGISTRO DE CONSULTA.
app.post("/consulta", (req, res) => {
  try {
    const db = readDB();
    const dados = req.body;
    const paciente = String(dados.paciente || "").trim();
    const medicacao = String(dados.medicacao || "").trim();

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
      ...dados,
      paciente,
      medicacao,
      id: gerarId(),
      dataConsulta: new Date().toISOString()
    };

    db.consultas.push(consulta);

    const triagemId = dados.triagemId || dados.idTriagem;

    if (triagemId) {
      const triagem = db.triagens.find(t =>
        String(t.id) === String(triagemId)
      );

      if (triagem) {
        triagem.status = "aguardando_desfecho";
      }
    }

    writeDB(db);

    res.status(201).json({
      sucesso: true,
      mensagem: "Consulta salva com sucesso.",
      consulta,
      estoque: medicamentoEstoque
    });
  } catch (erro) {
    console.error("Erro ao salvar consulta:", erro.message);
    res.status(500).json({ mensagem: "Erro ao salvar consulta." });
  }
});

// ===============================
// CHAMADAS DA TELA DA TV
// ===============================

let chamadaAtual = null;
let ultimasChamadas = [];

app.post("/tv/chamar", (req, res) => {
  try {
    const { paciente, risco, localTipo, localNumero, triagemId } = req.body;

    if (!paciente) {
      return res.status(400).json({
        mensagem: "Informe o nome do paciente."
      });
    }

    chamadaAtual = {
      id: gerarId(),
      paciente: String(paciente),
      risco: risco || "verde",
      localTipo: localTipo || "GUICHÊ",
      localNumero: String(localNumero || "1"),
      horario: new Date().toLocaleTimeString("pt-BR"),
      timestamp: Date.now()
    };

    ultimasChamadas.unshift(chamadaAtual);
    ultimasChamadas = ultimasChamadas.slice(0, 4);

    // Marca a triagem como chamada.
    const db = readDB();

    const triagem = db.triagens.find(t =>
      (triagemId && String(t.id) === String(triagemId)) ||
      (!triagemId && String(t.nome || t.paciente || "") === String(paciente))
    );

    if (triagem) {
      triagem.status = "chamado";
      triagem.chamadaEm = new Date().toISOString();
      chamadaAtual.triagemId = triagem.id;
      writeDB(db);
    }

    console.log("📢 Chamada para a TV:", chamadaAtual);

    res.json({
      sucesso: true,
      mensagem: "Paciente chamado na TV.",
      chamada: chamadaAtual
    });
  } catch (erro) {
    console.error("Erro ao chamar paciente:", erro.message);
    res.status(500).json({
      mensagem: "Não foi possível chamar o paciente."
    });
  }
});

// A TV consulta esta rota para atualizar a chamada.
app.get("/tv/chamada", (req, res) => {
  res.set("Cache-Control", "no-store");

  res.json({
    chamadaAtual,
    ultimasChamadas
  });
});

// Erros de JSON inválido.
app.use((erro, req, res, next) => {
  if (erro instanceof SyntaxError && erro.status === 400 && "body" in erro) {
    return res.status(400).json({
      mensagem: "O JSON enviado é inválido."
    });
  }

  console.error(erro);
  res.status(500).json({ mensagem: "Erro interno do servidor." });
});

app.listen(PORT, () => {
  console.log("---------------------------------------");
  console.log(" Hospital Inova Saúde");
  console.log(` Servidor: http://localhost:${PORT}`);
  console.log(` Triagem:  http://localhost:${PORT}/triagem.html`);
  console.log(` TV:       http://localhost:${PORT}/tv.html`);
  console.log(` Banco:    ${DB_FILE}`);
  console.log("---------------------------------------");
});
