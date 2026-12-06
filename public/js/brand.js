/**
 * Cuti 品牌图形。
 *
 * 字标来自 ../设计/svg/cuti-wordmark.svg，是纯路径、不依赖字体；
 * 这里用 currentColor 绘制笔画，让浅色 / 夜间模式都能自然继承文字颜色。
 * 橙色圆点是品牌规范里唯一允许的强调色。
 *
 * orbit + animated 的首屏版复刻了设计稿的描边动效：
 * 轨道先描出，字母逐笔写出，橙点回弹，两个节点沿轨道缓慢运行。
 */

const WORDMARK_PATHS = `
  <path d="M92.2 97.8A45 45 0 1 1 92.2 50.2" />
  <path d="M122 57V96a23 23 0 0 0 46 0V57" />
  <path d="M216 26V119" />
  <path d="M198 52h36" />
  <path d="M265 57V119" />
`;

let orbitId = 0;

function wordmarkGroup(transform, animated) {
  const pathAttrs = animated ? ' pathLength="1" class="cuti-letter"' : '';
  return `<g transform="${transform}">
    <g fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round">
      ${WORDMARK_PATHS.replace(/<path /g, `<path${pathAttrs} `)}
    </g>
    <circle class="${animated ? 'cuti-dot' : ''}" cx="265" cy="28" r="11" fill="#FF6B3D" />
  </g>`;
}

function orbitMarkup(animated) {
  const id = `cuti-orbit-${++orbitId}`;
  const pathAttrs = animated ? ` pathLength="1" class="cuti-orbit-line"` : '';
  const node = (className, cx, cy, radius, halo) => {
    const delay = className === 'cuti-node-b' ? '-6.3s' : '0s';
    if (!animated) {
      return `<g class="cuti-node ${className}">
        <circle cx="${cx}" cy="${cy}" r="${halo}" fill="#FF6B3D" opacity=".14" />
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="#FF6B3D" />
      </g>`;
    }
    // animateMotion 会把整个 group 平移到路径上的点，所以圆必须画在原点。
    return `<g class="cuti-node ${className}">
      <circle r="${halo}" fill="#FF6B3D" opacity=".14" />
      <circle r="${radius}" fill="#FF6B3D" />
      <animateMotion dur="18s" repeatCount="indefinite" begin="${delay}">
        <mpath href="#${id}" />
      </animateMotion>
    </g>`;
  };

  return `<g transform="rotate(-9 186 93)">
    <path id="${id}"${pathAttrs} d="M12 93A174 72 0 1 0 360 93A174 72 0 1 0 12 93" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".2" />
    ${node('cuti-node-a', 28.3, 62.6, 3.1, 8.5)}
    ${node('cuti-node-b', 358.3, 103, 2.7, 8.5)}
  </g>`;
}

/**
 * 纯字标（默认）或带轨道节点的首屏版。
 * @param {{ orbit?: boolean, animated?: boolean, className?: string, label?: string }} options
 */
export function cutiWordmark({ orbit = false, animated = false, className = '', label = 'Cuti' } = {}) {
  const classes = [
    'cuti-wordmark-svg',
    orbit ? 'is-orbit' : '',
    animated ? 'is-animated' : '',
    className
  ].filter(Boolean).join(' ');

  if (!orbit) {
    return `<svg class="${classes}" viewBox="0 0 276 111" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">
      ${wordmarkGroup('translate(0 -17)', animated)}
    </svg>`;
  }

  return `<svg class="${classes}" viewBox="0 0 372 186" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">
    ${orbitMarkup(animated)}
    ${wordmarkGroup('translate(48 36.5) translate(0 -17)', animated)}
  </svg>`;
}
