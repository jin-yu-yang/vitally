import TEXT from "./text.mjs";
const chapters = [["Clients", "Client intake", "The client submits Form 13614-C information.", "Intake received", "Prepare the return"], ["Volunteers", "Preparation and review", "A volunteer prepares the return. A different volunteer checks it before signing.", "Ready for review", "Assign an independent reviewer"], ["Site coordinators", "Signing and filing", "The site tracks signatures and records when the return is e-filed and accepted.", "Ready to sign", "Record the filing outcome"]];
const locale = document.querySelector('.locale');
const summary = locale.querySelector('summary');
const languages = Array.from(locale.querySelectorAll('[data-language]'));
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const copy = Array.from(document.querySelectorAll('[data-copy]'), node => [node, node.textContent]);
const stage = document.getElementById('product-stage');
const slides = Array.from(stage.querySelectorAll('.real-slide'));
const slideTitles = slides.map(slide => slide.querySelector('[data-copy]').textContent);
const demoTitle = document.getElementById('demo-title');
const next = document.getElementById('demo-next');
const pause = document.getElementById('demo-pause');
const program = document.getElementById('program');
const programCards = Array.from(program.querySelectorAll('.program-card'));
const programNodes = Array.from(program.querySelectorAll('.program-map span'));
const milestones = document.querySelector('.milestones');
const milestoneItems = Array.from(milestones.children);
const story = document.querySelector('.story-grid');
const chapterItems = Array.from(story.querySelectorAll('.chapter'));
const storyWindow = story.querySelector('.story-window');
const storyShots = Array.from(storyWindow.children);
let language = 'en';
let demoIndex = 0;
let chapterIndex = -1;
let paused = false;
let timer;
let scrollFrame;
let storyAnimation;

function tr(key) {
  const index = language === 'zh-Hans' ? 0 : language === 'zh-Hant' ? 1 : -1;
  return Object.hasOwn(TEXT, key) ? TEXT[key][index] ?? key : key;
}

function renderDemo(animate) {
  demoTitle.textContent = tr(slideTitles[demoIndex]);
  for (const [index, slide] of slides.entries()) {
    slide.hidden = index !== demoIndex;
    slide.classList.toggle('is-entering', index === demoIndex && animate && !motion.matches);
  }
}

function advance() {
  demoIndex = (demoIndex + 1) % slides.length;
  renderDemo(true);
}

function schedule() {
  clearInterval(timer);
  pause.hidden = motion.matches;
  next.hidden = !paused && !motion.matches;
  pause.textContent = tr(paused ? 'Resume demo' : 'Pause demo');
  if (!paused && !motion.matches && !document.hidden) timer = setInterval(advance, 4500);
}

function renderStory(index, animate) {
  chapterIndex = index;
  for (const [i, shot] of storyShots.entries()) shot.hidden = i !== index;
  chapterItems.forEach((item,i) => item.classList.toggle('active',i===index));
  storyAnimation?.cancel();
  if (animate && !motion.matches) {
    storyAnimation = storyWindow.animate(
      [{opacity:.35,transform:'translateY(17px) scale(.975)'},{opacity:1,transform:'none'}],
      {duration:490,easing:'cubic-bezier(.2,.7,.2,1)'}
    );
  }
}

// Keep the track and markers tied to the same smoothed progress value.
let timelineFrame;
let timelineTime;
let timelineTarget = 0;
let timelineProgress = 0;
let milestoneStops = [];

function paintTimeline(time) {
  timelineFrame = undefined;
  const elapsed = timelineTime === undefined ? 16 : time - timelineTime;
  const delta = timelineTarget - timelineProgress;
  timelineProgress = Math.abs(delta) < .002
    ? timelineTarget
    : timelineProgress + delta * (1 - Math.exp(-elapsed / 105));
  milestones.style.setProperty('--progress', timelineProgress);
  milestoneItems.forEach((item, index) => {
    item.classList.toggle('reached', timelineProgress >= milestoneStops[index]);
  });
  timelineTime = timelineProgress === timelineTarget ? undefined : time;
  if (timelineTime !== undefined) timelineFrame = requestAnimationFrame(paintTimeline);
}

function updateScroll() {
  scrollFrame = undefined;
  if (motion.matches) {
    stage.style.removeProperty('--drift');
    program.style.removeProperty('--program-progress');
    for (const item of [...programCards, ...programNodes]) item.classList.remove('active');
    cancelAnimationFrame(timelineFrame);
    timelineFrame = timelineTime = undefined;
    milestones.style.setProperty('--progress',1);
    milestoneItems.forEach(item => item.classList.remove('reached'));
    return;
  }
  const height = innerHeight;
  const cardBounds = programCards.map(card => card.getBoundingClientRect());
  const anchorY = height * .7;
  const last = cardBounds.at(-1);
  const travel = last.top - cardBounds[0].top;
  const position = travel > 0 ? (anchorY - cardBounds[0].top) / travel : 0;
  const routeProgress = Math.min(1, Math.max(0, position));
  const activeProgram = cardBounds.findLastIndex(rect => rect.top <= anchorY);
  program.style.setProperty('--program-progress', routeProgress);
  for (const [index, card] of programCards.entries()) {
    card.classList.toggle('active', index === activeProgram);
    programNodes[index].classList.toggle('active', index === activeProgram);
  }
  const drift = Math.min(1, Math.max(0, 1 - stage.getBoundingClientRect().top / height));
  const strip = milestones.getBoundingClientRect();
  const progress = Math.min(1,Math.max(0,(height * .91 - strip.top) / (height * .72)));
  stage.style.setProperty('--drift',drift);
  timelineTarget = progress;
  const positions = milestoneItems.map(item => {
    const rect = item.getBoundingClientRect();
    return innerWidth <= 720 ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
  });
  const first = positions[0];
  const span = positions.at(-1) - first;
  milestoneStops = positions.map(position => span > 0 ? (position - first) / span : 0);
  if (timelineFrame === undefined) timelineFrame = requestAnimationFrame(paintTimeline);
  const bounds = chapterItems.map(item => item.getBoundingClientRect());
  const anchor = height * (innerWidth <= 720 ? .73 : .53);
  const index = bounds.findIndex(rect => rect.bottom > anchor);
  const active = index === -1 ? bounds.length - 1 : index;
  const storyProgress = Math.min(1,Math.max(0,(anchor-bounds[0].top)/(bounds.at(-1).bottom-bounds[0].top)));
  story.style.setProperty('--story-progress',storyProgress);
  if (active !== chapterIndex) renderStory(active,true);
}
function queueScroll() {
  if (scrollFrame === undefined) scrollFrame = requestAnimationFrame(updateScroll);
}

function setLanguage(newLanguage) {
  language = newLanguage;
  document.documentElement.lang = language;
  document.title = tr('ViTally · Community tax assistance');
  const description = document.querySelector('meta[name="description"]');
  description.content = tr('ViTally brings clients, volunteers, and site coordinators together across the community tax assistance workflow.');
  for (const [node, key] of copy) node.textContent = tr(key);
  for (const image of document.querySelectorAll('[data-alt]')) image.alt = tr(image.dataset.alt);
  for (const item of document.querySelectorAll('[data-label]')) item.setAttribute('aria-label', tr(item.dataset.label));
  for (const button of languages) {
    const selected = button.dataset.language === language;
    button.setAttribute('aria-pressed',String(selected));
    if (selected) {
      const name = document.getElementById('language-name');
      name.textContent = button.textContent;
      name.lang = language;
    }
  }
  renderDemo(!stage.dataset.ready);
  stage.dataset.ready = "true";
  renderStory(Math.max(0, chapterIndex),false);
  schedule();
  queueScroll();
}

for (const button of languages) {
  button.addEventListener('click', () => {
    setLanguage(button.dataset.language);
    try { localStorage.setItem('vitally-landing-language', language); } catch {}
    locale.open = false;
    summary.focus();
  });
}
locale.addEventListener('keydown',event => {
  if (event.key !== 'Escape' || !locale.open) return;
  event.preventDefault();
  locale.open = false;
  summary.focus();
});
document.addEventListener('pointerdown',event => {
  if (!locale.contains(event.target)) locale.open = false;
});

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
const tabBar = document.querySelector('.role-tabs');
function selectTab(index) {
  if (tabs[index].getAttribute('aria-selected') === 'true') return;
  tabBar.style.setProperty('--selected-tab', index);
  for (const [i, tab] of tabs.entries()) {
    const selected = i === index;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panels[i].hidden = !selected;
    panels[i].classList.toggle('enter',selected);
  }
}
for (const [i,tab] of tabs.entries()) {
  tab.addEventListener('click', () => selectTab(i));
  tab.addEventListener('keydown',event => {
    const target = {ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectTab(target);
    tabs[target].focus();
  });
}

next.addEventListener('click',advance);
pause.addEventListener('click',() => {
  paused = !paused;
  schedule();
  if (!paused && document.activeElement === next) pause.focus();
});
document.getElementById('demo-controls').hidden = false;
document.addEventListener('visibilitychange',schedule);
window.addEventListener('scroll',queueScroll,{passive:true});
window.addEventListener('resize',queueScroll);
motion.addEventListener('change',() => { schedule(); queueScroll(); });

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      if (!motion.matches) entry.target.classList.add('enter');
      observer.unobserve(entry.target);
    }
  },{threshold:.16});
  document.querySelectorAll('.section-head,.chapter > *,.program-grid,.program-links,.trust > div,.faq-intro,.faq-group,.closing').forEach(item => observer.observe(item));
}

let saved;
try { saved = localStorage.getItem('vitally-landing-language'); } catch {}
setLanguage(languages.some(button => button.dataset.language === saved) ? saved : 'en');

