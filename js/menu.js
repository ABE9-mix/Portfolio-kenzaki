/* 挂载 StaggeredMenu（preact 渲染，无构建步骤） */
import { render, h } from '../vendor/lib/preact.mjs';
import StaggeredMenu from './StaggeredMenu.js';

const root = document.createElement('div');
root.id = 'menu-root';
document.body.appendChild(root);

const menuItems = [
  { label: 'Index', zh: '首页', ariaLabel: '回到首屏', link: '#p1' },
  { label: 'Idea', zh: '设计理念', ariaLabel: '设计理念', link: '#p2' },
  { label: 'Archive', zh: '选作档案', ariaLabel: '选作档案', link: '#p3' },
  { label: 'Feature', zh: '形式研究', ariaLabel: '形式研究', link: '#p4' },
  { label: 'Contact', zh: '联络', ariaLabel: '联络', link: '#pf' },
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
    menuButtonColor: '#7d110b',
    openMenuButtonColor: '#7d110b',
    changeMenuColorOnOpen: false,
    isFixed: true,
    closeOnClickAway: true,
  }),
  root
);
