/* 挂载 StaggeredMenu（preact 渲染，无构建步骤） */
import { render, h } from '../vendor/lib/preact.mjs';
import StaggeredMenu from './StaggeredMenu.js';

const root = document.createElement('div');
root.id = 'menu-root';
document.body.appendChild(root);

const menuItems = [
  { label: 'Index', ariaLabel: '回到首屏', link: '#p1' },
  { label: 'Structure', ariaLabel: '形式与功能', link: '#p2' },
  { label: 'Archive', ariaLabel: '选作档案', link: '#p3' },
  { label: 'Feature', ariaLabel: '形式研究', link: '#p4' },
  { label: 'Contact', ariaLabel: '联络', link: '#pf' },
];

const socialItems = [
  { label: 'Mail', link: 'mailto:hello@example.com' },
  { label: 'Web', link: '#' },
  { label: 'Social', link: '#' },
];

render(
  h(StaggeredMenu, {
    position: 'right',
    items: menuItems,
    socialItems,
    displaySocials: true,
    displayItemNumbering: true,
    colors: ['#e5352b', '#8f120c'],
    accentColor: '#8f120c',
    menuButtonColor: '#ffffff',
    openMenuButtonColor: '#7d110b',
    changeMenuColorOnOpen: true,
    isFixed: true,
    closeOnClickAway: true,
  }),
  root
);
