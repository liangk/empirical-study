#!/usr/bin/env node
/**
 * Step 0: what each way of importing a library costs in a browser bundle, with three bundlers.
 * The libraries are the ones Study 07's detector and core-engine 1.8.0's rules name, at the versions
 * that were current on the day of Study 07's scan (npm install --before).
 *
 * Usage: TOOLS=<folder with the bundlers> LIBS=<empty folder> node runtime/import-forms.js [package ...]
 * Writes results/import-forms.json.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sizes } = require('./bundle');
const BEFORE = '2026-04-06';
const LIBS = path.resolve(process.env.LIBS);
const ex = (src, name) => `import { ${name} } from '${src}'; export const a = ${name};`;
const def = (src, use = 'x') => `import x from '${src}'; export const a = ${use};`;
const ns = (src, name) => `import * as X from '${src}'; export const a = X.${name};`;
const all = (src) => `import * as X from '${src}'; export const a = (n) => X[n];`;

// The lodash functions the 51 applications of the loops story import most, most used first.
const MOST_USED = 'debounce isEqual cloneDeep groupBy capitalize get isEmpty omit sortBy pick clone filter merge has uniqBy escapeRegExp orderBy isObject uniq throttle find isNumber startCase upperFirst difference isNil camelCase compact findIndex isArray clamp pickBy set last noop min remove memoize isString intersection keyBy isNull map some assign omitBy reduce kebabCase mapKeys concat pull differenceBy isMatch without range keys chunk truncate identity isBoolean trim toString unset isUndefined flatten defaults isPlainObject sample partition mapValues includes flow defaultsDeep snakeCase findLast toPath first isFinite uniqueId sum size union xor uniqWith mergeWith'.split(' ');

// [group, packages to install, { form: code }]
const TABLE = [
  ['lodash', ['lodash', 'lodash-es'], {
    "import _ from 'lodash'": def('lodash', 'x.debounce'), "import { debounce } from 'lodash'": ex('lodash', 'debounce'), "import * as _ from 'lodash'": ns('lodash', 'debounce'),
    "import debounce from 'lodash/debounce'": def('lodash/debounce'), "import { debounce } from 'lodash-es'": ex('lodash-es', 'debounce'), "import * as _ from 'lodash-es'": ns('lodash-es', 'debounce'), "import _ from 'lodash-es'": def('lodash-es', 'x.debounce') }],
  ['lodash/fp', ['lodash'], { "import { groupBy } from 'lodash/fp'": ex('lodash/fp', 'groupBy'), "import groupBy from 'lodash/fp/groupBy'": def('lodash/fp/groupBy'), 'five functions from lodash/fp/*': ['groupBy', 'cloneDeep', 'get', 'isEqual', 'flow'].map((f) => `export { default as ${f} } from 'lodash/fp/${f}';`).join(' ') }],
  ['underscore', ['underscore'], { "import _ from 'underscore'": def('underscore', 'x.debounce'), "import { debounce } from 'underscore'": ex('underscore', 'debounce') }],
  ['lodash, more functions', ['lodash', 'lodash-es'], Object.fromEntries([5, 10, 20, 40, 60, 80].flatMap((n) => { const f = MOST_USED.slice(0, n); return [[`${n} from lodash-es`, `export { ${f.join(', ')} } from 'lodash-es';`]]; }))],
  ['moment', ['moment', 'dayjs', 'date-fns'], { "import moment from 'moment'": def('moment'), "import dayjs from 'dayjs'": def('dayjs'), "import { format } from 'date-fns'": ex('date-fns', 'format') }],
  ['moment-timezone', ['moment-timezone'], { "import moment from 'moment-timezone'": def('moment-timezone'), 'the build with ten years of data': def('moment-timezone/builds/moment-timezone-with-data-10-year-range') }],
  ['@mui/material', ['@mui/material', '@emotion/react', '@emotion/styled', 'react', 'react-dom'], { one: ex('@mui/material', 'Button'), path: def('@mui/material/Button'), everything: all('@mui/material') }],
  ['@mui/icons-material', ['@mui/icons-material', '@mui/material', '@emotion/react', '@emotion/styled', 'react', 'react-dom'], { one: ex('@mui/icons-material', 'Home'), path: def('@mui/icons-material/Home'), everything: all('@mui/icons-material') }],
  ['@mui/lab', ['@mui/lab', '@mui/material', '@emotion/react', '@emotion/styled', 'react', 'react-dom'], { one: ex('@mui/lab', 'Masonry'), path: def('@mui/lab/Masonry'), everything: all('@mui/lab') }],
  ['antd', ['antd', 'react', 'react-dom'], { one: ex('antd', 'Button'), path: def('antd/es/button'), everything: all('antd'), 'four, as in the Study 07 fixture': "import { Button, Input, Table, Modal } from 'antd'; export { Button, Input, Table, Modal };" }],
  ['@ant-design/icons', ['@ant-design/icons', 'react', 'react-dom'], { one: ex('@ant-design/icons', 'HomeOutlined'), path: def('@ant-design/icons/es/icons/HomeOutlined'), everything: all('@ant-design/icons') }],
  ['@chakra-ui/react', ['@chakra-ui/react', '@emotion/react', 'react', 'react-dom'], { one: ex('@chakra-ui/react', 'Button'), path: ex('@chakra-ui/react/button', 'Button'), everything: all('@chakra-ui/react') }],
  ['@mantine/core', ['@mantine/core', '@mantine/hooks', 'react', 'react-dom'], { one: ex('@mantine/core', 'Button'), everything: all('@mantine/core') }],
  ['@mantine/hooks', ['@mantine/hooks', 'react', 'react-dom'], { one: ex('@mantine/hooks', 'useDisclosure'), everything: all('@mantine/hooks') }],
  ['@headlessui/react', ['@headlessui/react', 'react', 'react-dom'], { one: ex('@headlessui/react', 'Switch'), everything: all('@headlessui/react') }],
  ['@heroicons/react', ['@heroicons/react', 'react', 'react-dom'], { one: ex('@heroicons/react/24/outline', 'HomeIcon'), path: def('@heroicons/react/24/outline/HomeIcon'), everything: all('@heroicons/react/24/outline') }],
  ['react-bootstrap', ['react-bootstrap', 'react', 'react-dom'], { one: ex('react-bootstrap', 'Button'), path: def('react-bootstrap/Button'), everything: all('react-bootstrap') }],
  ['reactstrap', ['reactstrap', 'react', 'react-dom'], { one: ex('reactstrap', 'Button'), everything: all('reactstrap') }],
  ['semantic-ui-react', ['semantic-ui-react', 'react', 'react-dom'], { one: ex('semantic-ui-react', 'Button'), path: def('semantic-ui-react/dist/es/elements/Button/Button.js'), everything: all('semantic-ui-react') }],
  ['grommet', ['grommet', 'grommet-icons', 'styled-components', 'react', 'react-dom'], { one: ex('grommet', 'Button'), path: ex('grommet/components/Button', 'Button'), everything: all('grommet') }],
  ['evergreen-ui', ['evergreen-ui', 'react', 'react-dom'], { one: ex('evergreen-ui', 'Button'), everything: all('evergreen-ui') }],
  ['rsuite', ['rsuite', 'react', 'react-dom'], { one: ex('rsuite', 'Button'), path: def('rsuite/Button'), everything: all('rsuite') }],
  ['primereact', ['primereact', 'react', 'react-dom'], { one: ex('primereact/button', 'Button'), everything: all('primereact/primereact.all') }],
  ['d3', ['d3', 'd3-selection'], { "import * as d3 from 'd3'": ns('d3', 'select'), "import { select } from 'd3'": ex('d3', 'select'), 'import * as d3, looked up by name': all('d3') }],
  ['three', ['three'], { "import * as THREE from 'three'": ns('three', 'Vector3'), "import { Vector3 } from 'three'": ex('three', 'Vector3'), 'import * as THREE, looked up by name': all('three') }],
  ['rxjs', ['rxjs'], { "import * as Rx from 'rxjs'": ns('rxjs', 'Subject'), "import { Subject } from 'rxjs'": ex('rxjs', 'Subject'), 'import * as Rx, looked up by name': all('rxjs') }],
  ['rxjs 5', ['rxjs@5'], { "import * as Rx from 'rxjs'": ns('rxjs', 'Subject'), "import { Subject } from 'rxjs'": ex('rxjs', 'Subject'), "import { Subject } from 'rxjs/Subject'": ex('rxjs/Subject', 'Subject') }],
  ['react-icons', ['react-icons', 'react'], { "import * as Fa from 'react-icons/fa'": ns('react-icons/fa', 'FaHome'), "import { FaHome } from 'react-icons/fa'": ex('react-icons/fa', 'FaHome'), 'import * as Fa, looked up by name': all('react-icons/fa') }],
  ['lucide-react', ['lucide-react', 'react'], { one: ex('lucide-react', 'House'), 'import *, looked up by name': all('lucide-react'), 'import { icons }': "import { icons } from 'lucide-react'; export const a = (n) => icons[n];" }],
  ['@fortawesome/free-solid-svg-icons', ['@fortawesome/free-solid-svg-icons'], { one: ex('@fortawesome/free-solid-svg-icons', 'faHouse'), 'import { fas }': ex('@fortawesome/free-solid-svg-icons', 'fas') }],
  ['@tabler/icons-react', ['@tabler/icons-react', 'react'], { one: ex('@tabler/icons-react', 'IconHome'), 'import *, looked up by name': all('@tabler/icons-react') }],
  ['@phosphor-icons/react', ['@phosphor-icons/react', 'react'], { one: ex('@phosphor-icons/react', 'House'), 'import *, looked up by name': all('@phosphor-icons/react') }],
  ['@radix-ui/react-icons', ['@radix-ui/react-icons', 'react'], { one: ex('@radix-ui/react-icons', 'HomeIcon'), 'import *, looked up by name': all('@radix-ui/react-icons') }],
  ['lucide-vue-next', ['lucide-vue-next', 'vue'], { one: ex('lucide-vue-next', 'House'), 'import *, looked up by name': all('lucide-vue-next') }],
  ['simple-icons', ['simple-icons'], { one: ex('simple-icons', 'siGithub'), 'import *, looked up by name': all('simple-icons') }],
  ['@fortawesome/free-brands-svg-icons', ['@fortawesome/free-brands-svg-icons'], { one: ex('@fortawesome/free-brands-svg-icons', 'faGithub'), 'import { fab }': ex('@fortawesome/free-brands-svg-icons', 'fab') }],
  ['@fortawesome/free-regular-svg-icons', ['@fortawesome/free-regular-svg-icons'], { one: ex('@fortawesome/free-regular-svg-icons', 'faHeart'), 'import { far }': ex('@fortawesome/free-regular-svg-icons', 'far') }],
  ['react-syntax-highlighter', ['react-syntax-highlighter', 'react'], { "import Highlighter from 'react-syntax-highlighter'": def('react-syntax-highlighter'), 'import { Prism }': ex('react-syntax-highlighter', 'Prism'), 'PrismLight and one language': "import Light from 'react-syntax-highlighter/dist/esm/prism-light'; import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'; Light.registerLanguage('json', json); export const a = Light;" }],
  ['@uiw/codemirror-extensions-langs', ['@uiw/codemirror-extensions-langs', '@codemirror/lang-json', '@codemirror/view', '@codemirror/state', '@codemirror/language', '@codemirror/autocomplete', '@codemirror/legacy-modes'], { "import { loadLanguage }": ex('@uiw/codemirror-extensions-langs', 'loadLanguage'), 'import { langs }': ex('@uiw/codemirror-extensions-langs', 'langs'), "import { json } from '@codemirror/lang-json'": ex('@codemirror/lang-json', 'json') }],
  ['echarts-for-react', ['echarts-for-react', 'echarts', 'react'], { "import ReactECharts from 'echarts-for-react'": def('echarts-for-react'), 'echarts-for-react/lib/core and a line chart': "import Core from 'echarts-for-react/lib/core'; import * as echarts from 'echarts/core'; import { LineChart } from 'echarts/charts'; import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'; import { CanvasRenderer } from 'echarts/renderers'; echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]); export const a = [Core, echarts];" }],
  ['jquery', ['jquery'], { "import $ from 'jquery'": def('jquery') }],
  ['axios', ['axios'], { "import axios from 'axios'": def('axios') }],
  ['bluebird', ['bluebird'], { "import Promise from 'bluebird'": def('bluebird') }],
  ['uuid', ['uuid'], { "import { v4 } from 'uuid'": ex('uuid', 'v4'), everything: all('uuid') }],
  ['validator', ['validator'], { "import validator from 'validator'": def('validator', 'x.isEmail'), "import isEmail from 'validator/es/lib/isEmail'": def('validator/es/lib/isEmail'), "import isEmail from 'validator/lib/isEmail'": def('validator/lib/isEmail') }],
  ['numeral', ['numeral'], { "import numeral from 'numeral'": def('numeral') }],
  ['crypto-js', ['crypto-js'], { "import CryptoJS from 'crypto-js'": def('crypto-js', 'x.SHA256'), "import { SHA256 } from 'crypto-js'": ex('crypto-js', 'SHA256'), "import SHA256 from 'crypto-js/sha256'": def('crypto-js/sha256') }],
  ['core-js', ['core-js'], { "import 'core-js'": "import 'core-js';", "import 'core-js/stable'": "import 'core-js/stable';", "import 'core-js/actual/array/at'": "import 'core-js/actual/array/at';" }],
  ['chalk', ['chalk', 'picocolors'], { "import chalk from 'chalk'": def('chalk'), "import pc from 'picocolors'": def('picocolors') }],
  ['highlight.js', ['highlight.js'], { "import hljs from 'highlight.js'": def('highlight.js'), "import hljs from 'highlight.js/lib/common'": def('highlight.js/lib/common'), 'core and one language': "import hljs from 'highlight.js/lib/core'; import js from 'highlight.js/lib/languages/javascript'; hljs.registerLanguage('javascript', js); export const a = hljs;" }],
  ['echarts', ['echarts'], { "import * as echarts from 'echarts'": ns('echarts', 'init'), "import { init } from 'echarts'": ex('echarts', 'init'), 'core and a line chart': "import * as echarts from 'echarts/core'; import { LineChart } from 'echarts/charts'; import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'; import { CanvasRenderer } from 'echarts/renderers'; echarts.use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]); export const a = echarts.init;" }],
];

(async () => {
  const file = path.join(__dirname, '..', 'results', 'import-forms.json');
  const only = process.argv.slice(2);
  const out = only.length && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { before: BEFORE, tools: {}, libraries: {} };
  for (const t of ['esbuild', 'webpack', 'rollup']) out.tools[t] = JSON.parse(fs.readFileSync(path.join(process.env.TOOLS, 'node_modules', t, 'package.json'))).version;
  for (const [name, packages, forms] of TABLE) {
    if (only.length && !only.includes(name)) continue;
    const dir = path.join(LIBS, name.replace(/[@/ ]/g, '_'));
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
      execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts', `--before=${BEFORE}`, ...packages], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    }
    const main = packages[0].replace(/(.)@.*$/, '$1');
    const rec = { version: JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', main, 'package.json'))).version, forms: {} };
    for (const [form, code] of Object.entries(forms)) {
      rec.forms[form] = await sizes(code, dir);
      console.log(name, rec.version, '|', form, '|', ...Object.entries(rec.forms[form]).map(([b, s]) => `${b} ${s.error ? 'ERR ' + s.error : (s.gzip / 1000).toFixed(1)}`));
    }
    out.libraries[name] = rec;
    fs.writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
  }
})();
