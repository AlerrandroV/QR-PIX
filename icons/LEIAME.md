# Logos de bancos e marcas

Usados por `brands.js` só para **identificar** a instituição ou o serviço. Todos ficam no próprio site: mostrar um logo não envia nada a terceiros.

| Pasta | Origem | Licença dos arquivos |
|---|---|---|
| `banks/` | [react-bancos](https://github.com/henriquezolini/react-bancos) 0.11.0, de Henrique Zolini | MIT |
| `brands/pix*`, `whatsapp-mono`, `instagram-mono` | [Simple Icons](https://simpleicons.org) 16.41.0 | CC0-1.0 |
| `brands/google`, `whatsapp` | [gilbarbara/logos](https://github.com/gilbarbara/logos) | CC0-1.0 |
| `brands/instagram` | [skill-icons](https://github.com/tandpfun/skill-icons) | MIT |

Os arquivos foram reduzidos com SVGO, e alguns ganharam margem para caber no recorte circular. A licença cobre o desenho do arquivo, **não a marca**: cada logo pertence à respectiva empresa.

## Incluir um banco

1. Coloque o SVG **quadrado** e com fundo em `banks/<id>.svg`, sem `<script>` nem referências externas.
2. Adicione `<id>: ['Nome exibido', 'apelido', …]` em `BANKS`, no `brands.js`.
3. Rode `node --test tests/brands/*.test.js`.
