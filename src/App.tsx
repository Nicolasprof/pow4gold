import React, { useEffect, useRef, useState } from 'react';
import {
  Trash2,
  Upload,
  Crosshair,
  Users,
  AlertCircle,
  Download,
  ArrowLeftRight,
  FileUp,
  ShoppingBag,
  DollarSign,
  Medal,
} from 'lucide-react';

// Import high-resolution images for each luxury item. These assets live
// under src/assets and are generated via imagegen. When bundled with
// Vite the imported variables resolve to the final asset paths. They are
// later loaded into Image objects for drawing in the showcase.
import rolexImg from './assets/rolex.png';
import rmWatchImg from './assets/rm-watch.png';
import patekImg from './assets/patek.png';
import diamondRingImg from './assets/diamond-ring.png';
import goldNecklaceImg from './assets/gold-necklace.png';
import cartierBraceletImg from './assets/cartier-bracelet.png';
import hermesBagImg from './assets/hermes-bag.png';

// Runtime cache of Image elements keyed by item id. Populated via
// the preload effect below. Once an image finishes loading it can
// be drawn directly into the canvas. This cache is module-scoped
// to avoid recreating images on every re-render.
const imageCache: { [id: string]: HTMLImageElement } = {};

// ---------------------------------------------------------------------------
// Configuration constants
//
// These values control the appearance of the game world and characters. They
// can be tweaked to adjust colours and behaviour without changing the rest
// of the logic. New constants are added below for sunset hues and store
// inventory. Colours are defined in plain strings so they can be easily
// swapped out for your own palette.

const STORAGE_KEY = 'pdf_walkers_v6_final';

const COLORS = {
  skyTop: '#FFB347',
  skyBottom: '#87CEEB',
  road: '#2A2A2A',
  sidewalk: '#999999',
  building: ['#555566', '#665555', '#556655', '#606080', '#4A4A6A'],
  bones: '#EEEEEE',
  blood: '#AA0000',
  textBg: 'rgba(0, 0, 0, 0.8)',
  text: '#FFFFFF',
};

// Index of the building that acts as the store showcase. Setting this
// constant to a negative value disables the per-index showcase logic.
// The showcase will instead be drawn centred on the screen in the
// game loop below.
const STORE_BUILDING_INDEX = -1;

const SKIN_TONES = ['#FFDCB1', '#E0AC69', '#8D5524', '#C68642', '#F1C27D', '#FFAD60'];
const HAIR_COLORS = ['#000000', '#4A321F', '#B55239', '#E6CEA0', '#555555', '#F0E68C'];

// Types for walkers, cars, particles and store items. Keeping type
// definitions explicit helps the compiler catch mistakes and improves
// editor autocomplete.
type Gender = 'male' | 'female';
type HairStyle = 'bald' | 'short' | 'spikey' | 'parted' | 'long' | 'ponytail' | 'bob' | 'afro';
type Accessory = 'none' | 'glasses' | 'beard' | 'necklace';

interface Walker {
  id: string;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  gender: Gender;
  skinColor: string;
  hairColor: string;
  hairStyle: HairStyle;
  accessory: Accessory;
  heightMod: number;
  widthMod: number;
  scale: number;
  walkingFrame: number;
  targetX: number;
  state: 'idle' | 'walking';
  // Indicates if the walker is currently crossing the road. When true,
  // the walker targets a vertical position on the opposite sidewalk.
  crossing?: boolean;
  // Target Y coordinate when crossing. Undefined when not crossing.
  targetY?: number;
  // Outfit type determines how the character's clothing is drawn. Pants
  // and shorts are used for masculine characters, while dress and skirt
  // are used for feminine characters. Additional variations could be
  // added in the future.
  outfitType: 'pants' | 'shorts' | 'dress' | 'skirt';
  // Colours for the top and bottom garments as well as the shoes. These
  // are chosen at random when the walker is spawned and allow greater
  // variation in appearance. For dresses the bottom colour is ignored.
  topColor: string;
  bottomColor: string;
  shoeColor: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  type: 'bone' | 'blood' | 'smoke' | 'light';
  rotation: number;
  rotSpeed: number;
  scale: number;
}

interface Car {
  x: number;
  y: number;
  speed: number;
  color: string;
  width: number;
  type: 'sedan' | 'truck';
  headlights: boolean;
}

// Angel entity spawned after a walker is eliminated. Angels float upward
// and hover in the sky with the name of the associated PDF. They can
// be clicked to trigger a white explosion and then disappear.
interface Angel {
  id: string;
  name: string;
  x: number;
  y: number;
  vy: number;
  state: 'rising' | 'hovering';
}

interface StoreItem {
  id: string;
  name: string;
  price: number;
  /**
   * Path to the item's image. When generating a shop showcase this
   * property allows us to map an item to an imported asset. Not every
   * entry must define an image; when undefined a coloured circle is
   * drawn instead.
   */
  image?: string;
}

// Catalogue of luxury items available in the shop. Each item has a unique
// identifier, a name and a price. The shop will choose a few of these
// entries each day. More items can be added here to expand the catalogue.
const ITEM_CATALOG: StoreItem[] = [
  { id: 'rolex', name: 'Relógio Rolex Submariner', price: 500, image: rolexImg },
  { id: 'rm-watch', name: 'Richard Mille RM11', price: 1200, image: rmWatchImg },
  { id: 'patek', name: 'Patek Philippe Nautilus', price: 1500, image: patekImg },
  { id: 'diamond-ring', name: 'Anel de Diamantes', price: 800, image: diamondRingImg },
  { id: 'gold-necklace', name: 'Colar de Ouro', price: 700, image: goldNecklaceImg },
  { id: 'cartier-bracelet', name: 'Bracelete Cartier Love', price: 900, image: cartierBraceletImg },
  { id: 'hermes-bag', name: 'Bolsa Hermès', price: 2000, image: hermesBagImg },
];

// Main application component. The game runs inside a full-screen canvas
// element. UI overlays provide controls, stats, store and inventory. All
// drawing is performed in imperative canvas code inside the game loop.
export default function App() {
  // Canvas and container references
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<number>();

  // Refs to mutable game state not tied to React updates. Using refs
  // avoids expensive re-renders on every frame. When modifying these
  // arrays directly, remember to call saveGame() when appropriate so
  // that the state persists across reloads.
  const walkersRef = useRef<Walker[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const carsRef = useRef<Car[]>([]);

  // Angels that appear after walkers are eliminated. This ref holds
  // floating spirits that can be shot again to trigger a light explosion.
  const angelsRef = useRef<Angel[]>([]);
  const mouseRef = useRef({ x: 0, y: 0 });
  const cameraRef = useRef({ x: 0, targetX: 0 });
  const keysRef = useRef<{ [key: string]: boolean }>({});

  // React state hooks for UI feedback and shop mechanics
  const [count, setCount] = useState(0);
  const [mode, setMode] = useState<'view' | 'aim'>('view');
  const [shake, setShake] = useState(0);
  const [bloodOverlay, setBloodOverlay] = useState(0);
  const [money, setMoney] = useState(0);
  const [kills, setKills] = useState(0);
  const [medals, setMedals] = useState(0);
  const [storeItems, setStoreItems] = useState<StoreItem[]>([]);
  const [inventory, setInventory] = useState<StoreItem[]>([]);
  const [storeOpen, setStoreOpen] = useState(false);

  // Initialise a deterministic pseudo-random generator based on the
  // current date. This ensures the shop offers the same items for all
  // players on a given day, and different items on different days.
  useEffect(() => {
    const daySeed = new Date().toISOString().slice(0, 10);
    let seed = 0;
    for (const char of daySeed) seed += char.charCodeAt(0);
    function random() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    }
    const available = [...ITEM_CATALOG];
    const dailyItems: StoreItem[] = [];
    while (available.length > 0 && dailyItems.length < 3) {
      const idx = Math.floor(random() * available.length);
      dailyItems.push(available.splice(idx, 1)[0]);
    }
    setStoreItems(dailyItems);
  }, []);

  // -------------------------------------------------------------------------
  // Preload item images into an in-memory cache. Each image is created
  // synchronously and stored in the `imageCache`. When the asset has
  // finished loading it will be available for drawing into the canvas.
  useEffect(() => {
    ITEM_CATALOG.forEach((item) => {
      if (item.image && !imageCache[item.id]) {
        const img = new Image();
        img.src = item.image;
        img.onload = () => {
          imageCache[item.id] = img;
        };
      }
    });
  }, []);

  // Helper functions for randomised walker attributes
  const detectGender = (filename: string): Gender => {
    // Strip any directory paths and extension so we only analyse the base name.
    const baseName = filename.replace(/\\/g, '/').split('/').pop()!.split('.')[0];
    const clean = baseName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const maleKeywords = [
      'homem',
      'man',
      'male',
      'menino',
      'boy',
      'pai',
      'sr',
      'mr',
      'senhor',
      'dr',
      'joao',
      'pedro',
      'carlos',
      'lucas',
      'gabriel',
      'paulo',
      'matheus',
      'felipe',
      'bruno',
      'rodrigo',
      'gustavo',
      'andre',
      'marcos',
      'rafael',
      'daniel',
      'marcelo',
      'eduardo',
      'guilherme',
      'leandro',
      'tiago',
      'ricardo',
      'luciano',
      'jorge',
      'fernando',
      'fabio',
      'leonardo',
      'alexandre',
      'caio',
      'vitor',
      'thiago',
      'avô',
      'tio',
      'filho',
      'neto',
      'sobrinho',
      'marido',
      'namorado',
    ];
    const femaleKeywords = [
      'mulher',
      'woman',
      'female',
      'menina',
      'girl',
      'mae',
      'sra',
      'mrs',
      'ms',
      'senhora',
      'dra',
      'maria',
      'ana',
      'julia',
      'clara',
      'fernanda',
      'patricia',
      'aline',
      'sandra',
      'camila',
      'amanda',
      'bruna',
      'jessica',
      'leticia',
      'beatriz',
      'larissa',
      'mariana',
      'vanessa',
      'carol',
      'caroline',
      'carolina',
      'dani',
      'daniela',
      'gabriela',
      'renata',
      'avó',
      'tia',
      'filha',
      'neta',
      'sobrinha',
      'esposa',
      'namorada',
    ];
    if (maleKeywords.some((k) => clean.includes(k))) return 'male';
    if (femaleKeywords.some((k) => clean.includes(k))) return 'female';
    // Simple heuristic: many feminine names in Portuguese end in "a",
    // whereas masculine names often end in "o". Use the last letter
    // before the extension if present. If no match is found, fall back
    // to a random assignment.
    const letters = clean.match(/[a-z]+/g);
    if (letters && letters.length > 0) {
      const lastWord = letters[letters.length - 1];
      const lastChar = lastWord[lastWord.length - 1];
      if (lastChar === 'a') return 'female';
      if (lastChar === 'o') return 'male';
    }
    return Math.random() > 0.5 ? 'male' : 'female';
  };
  const getRandomHair = (gender: Gender): HairStyle => {
    if (gender === 'male') {
      const styles: HairStyle[] = ['bald', 'short', 'spikey', 'parted', 'afro'];
      return styles[Math.floor(Math.random() * styles.length)];
    } else {
      const styles: HairStyle[] = ['long', 'ponytail', 'bob', 'afro', 'short'];
      return styles[Math.floor(Math.random() * styles.length)];
    }
  };
  const getRandomAccessory = (gender: Gender): Accessory => {
    const chance = Math.random();
    if (chance > 0.7) {
      if (gender === 'male') {
        return Math.random() > 0.5 ? 'beard' : 'glasses';
      } else {
        return Math.random() > 0.5 ? 'necklace' : 'glasses';
      }
    }
    return 'none';
  };

  // Persist walkers to localStorage and update the count display. This is
  // called whenever we add or remove walkers. Saving only the walkers
  // array avoids serialising other state like particles or cars.
  const saveGame = () => {
    const data = walkersRef.current;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    setCount(data.length);
  };

  // Persist inventory whenever it changes. This keeps the showcase
  // contents across sessions. The JSON export/import currently only
  // handles walkers; if you want to export your inventory as well you
  // could extend download/upload to include it.
  useEffect(() => {
    localStorage.setItem('inventory', JSON.stringify(inventory));
  }, [inventory]);

  // Persist money, kills and medals to localStorage when they change.
  // This allows the player to reload the page and retain their progress.
  useEffect(() => {
    localStorage.setItem('money', money.toString());
  }, [money]);
  useEffect(() => {
    localStorage.setItem('kills', kills.toString());
  }, [kills]);
  useEffect(() => {
    localStorage.setItem('medals', medals.toString());
  }, [medals]);

  // Export the walkers list as a JSON download. This allows backing up
  // progress. This export now includes money, kills, medals and
  // inventory so that the entire game state can be restored.
  const downloadJSON = () => {
    const exportData = {
      walkers: walkersRef.current,
      money,
      kills,
      medals,
      inventory,
    };
    const dataStr =
      'data:text/json;charset=utf-8,' +
      encodeURIComponent(JSON.stringify(exportData, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute('href', dataStr);
    downloadAnchorNode.setAttribute('download', 'cidade_dos_pdfs.json');
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  // Load walkers from a backup file. The user can choose to replace
  // the existing population or merge with it. IDs are regenerated
  // when merging to avoid duplicates.
  const handleJsonUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const content = e.target?.result as string;
          const parsed = JSON.parse(content);
          if (Array.isArray(parsed)) {
            // Legacy format: just an array of walkers
            if (
              confirm(
                'Você quer SUBSTITUIR a cidade atual pelo backup? (Clique em Cancelar para apenas ADICIONAR os bonecos do backup)',
              )
            ) {
              walkersRef.current = parsed;
            } else {
              const newWalkers = parsed.map((w: any) => ({
                ...w,
                id: crypto.randomUUID(),
              }));
              walkersRef.current = [...walkersRef.current, ...newWalkers];
            }
            setCount(walkersRef.current.length);
            saveGame();
          } else if (
            typeof parsed === 'object' &&
            parsed.walkers &&
            Array.isArray(parsed.walkers)
          ) {
            // New format: full game state
            if (
              confirm(
                'Você quer SUBSTITUIR a cidade e estatísticas pelo backup? (Clique em Cancelar para apenas ADICIONAR os bonecos do backup)',
              )
            ) {
              walkersRef.current = parsed.walkers;
              setMoney(parsed.money || 0);
              setKills(parsed.kills || 0);
              setMedals(parsed.medals || 0);
              if (Array.isArray(parsed.inventory)) {
                setInventory(parsed.inventory);
              }
            } else {
              const newWalkers = parsed.walkers.map((w: any) => ({
                ...w,
                id: crypto.randomUUID(),
              }));
              walkersRef.current = [...walkersRef.current, ...newWalkers];
              if (Array.isArray(parsed.inventory)) {
                setInventory((inv) => [...inv, ...parsed.inventory]);
              }
            }
            setCount(walkersRef.current.length);
            saveGame();
          } else {
            alert('Arquivo JSON inválido!');
          }
        } catch (err) {
          console.error(err);
          alert('Erro ao ler JSON. Verifique o formato.');
        }
      };
      reader.readAsText(file);
    }
    event.target.value = '';
  };

  // Keyboard event handlers. Pressing arrow keys or WASD scrolls the
  // camera. We capture key down and up separately to support smooth
  // movement when held.
  const handleKeyDown = (e: KeyboardEvent) => {
    keysRef.current[e.code] = true;
  };
  const handleKeyUp = (e: KeyboardEvent) => {
    keysRef.current[e.code] = false;
  };

  // Mouse wheel scroll moves the camera left/right when not zooming. We
  // ignore ctrl+wheel to avoid interfering with browser zoom shortcuts.
  const handleWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return;
    cameraRef.current.targetX += e.deltaY;
  };

  // Track the mouse position relative to the canvas for hit detection.
  const handleMouseMove = (e: React.MouseEvent) => {
    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      mouseRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }
  };

  // Handle clicks on the canvas. When in aim mode, we shoot at the
  // clicked position and remove any walker whose bounding box contains
  // the click. Points and money are awarded for each elimination. Kills
  // also grant medals every 5 hits.
  const handleCanvasClick = () => {
    if (mode !== 'aim') return;
    const worldMx = mouseRef.current.x + cameraRef.current.x;
    const worldMy = mouseRef.current.y;
    // Check angels first
    for (let i = angelsRef.current.length - 1; i >= 0; i--) {
      const a = angelsRef.current[i];
      if (
        worldMx >= a.x - 40 &&
        worldMx <= a.x + 40 &&
        worldMy >= a.y - 40 &&
        worldMy <= a.y + 40
      ) {
        // Clicked an angel: trigger light explosion and remove
        createLightExplosion(a.x, a.y - 20);
        angelsRef.current.splice(i, 1);
        return;
      }
    }
    // Check walkers
    let hitIndex = -1;
    for (let i = walkersRef.current.length - 1; i >= 0; i--) {
      const w = walkersRef.current[i];
      if (
        worldMx >= w.x - 45 &&
        worldMx <= w.x + 45 &&
        worldMy >= w.y - 130 &&
        worldMy <= w.y + 20
      ) {
        hitIndex = i;
        break;
      }
    }
    if (hitIndex !== -1) {
      const target = walkersRef.current[hitIndex];
      createExplosion(target.x, target.y);
      walkersRef.current.splice(hitIndex, 1);
      // Spawn an angel at the target's position
      angelsRef.current.push({
        id: target.id,
        name: target.name,
        x: target.x,
        y: target.y - 60,
        vy: -2,
        state: 'rising',
      });
      saveGame();
      // Award points and money
      setKills((prev) => {
        const newKills = prev + 1;
        if (newKills % 5 === 0) setMedals((m) => m + 1);
        return newKills;
      });
      setMoney((prev) => prev + 50);
    }
  };

  // Spawn a car at a given offset. Cars drive from left to right and
  // respawn off-screen when leaving the view. Each car has a random
  // speed, width and colour. Trucks appear with a lower probability.
  const spawnCar = (xOffset = 0) => {
    const laneY = 380 + Math.random() * 100;
    carsRef.current.push({
      x: xOffset || -200,
      y: laneY,
      speed: 4 + Math.random() * 6,
      color: `hsl(${Math.random() * 360}, 50%, 40%)`,
      width: 100 + Math.random() * 60,
      type: Math.random() > 0.7 ? 'truck' : 'sedan',
      headlights: Math.random() > 0.5,
    });
  };

  // Create an explosion of bones, blood and smoke at a position when a
  // walker is hit. Each particle is given a random velocity and lifetime.
  const createExplosion = (x: number, y: number) => {
    for (let i = 0; i < 20; i++) {
      particlesRef.current.push({
        x,
        y: y - 50,
        vx: (Math.random() - 0.5) * 30,
        vy: (Math.random() - 1) * 25 - 10,
        life: 1.5,
        type: 'bone',
        rotation: Math.random() * Math.PI,
        rotSpeed: Math.random() - 0.5,
        scale: 0.8 + Math.random() * 0.5,
      });
    }
    for (let i = 0; i < 80; i++) {
      particlesRef.current.push({
        x,
        y: y - 50,
        vx: (Math.random() - 0.5) * 20,
        vy: (Math.random() - 0.5) * 20,
        life: 1.0 + Math.random() * 0.5,
        type: 'blood',
        rotation: 0,
        rotSpeed: 0,
        scale: 1 + Math.random() * 2,
      });
    }
    for (let i = 0; i < 10; i++) {
      particlesRef.current.push({
        x,
        y: y - 40,
        vx: (Math.random() - 0.5) * 10,
        vy: -5 - Math.random() * 5,
        life: 2.0,
        type: 'smoke',
        rotation: Math.random() * Math.PI,
        rotSpeed: 0.1,
        scale: 2 + Math.random() * 3,
      });
    }
    setShake(30);
    setBloodOverlay(0.6);
  };

  // Spawn a burst of light particles. Used when angels are shot. White
  // particles radiate outward and fade quickly. This does not award
  // points but provides visual feedback.
  const createLightExplosion = (x: number, y: number) => {
    for (let i = 0; i < 50; i++) {
      particlesRef.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 20,
        vy: (Math.random() - 0.5) * 20,
        life: 1.0 + Math.random() * 0.5,
        type: 'light',
        rotation: 0,
        rotSpeed: 0,
        scale: 1 + Math.random() * 2,
      });
    }
  };

  // Draw a car using basic shapes. This function adds more detail
  // compared to the original version: shadows, cabins and windows. The car
  // coordinates are relative to the world, not the screen.
  const drawCar = (ctx: CanvasRenderingContext2D, car: Car) => {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(5, 35, car.width, 10);
    // Body
    ctx.fillStyle = car.color;
    if (car.type === 'truck') {
      // Trailer
      ctx.fillRect(0, -40, car.width, 30);
      // Cabin
      ctx.fillRect(car.width - 40, -55, 40, 45);
      // Windscreen
      ctx.fillStyle = '#88CCFF';
      ctx.fillRect(car.width - 35, -50, 25, 15);
    } else {
      // Sedan body
      ctx.fillRect(0, -25, car.width, 20);
      // Roof shape
      ctx.beginPath();
      ctx.moveTo(10, -25);
      ctx.lineTo(car.width - 10, -25);
      ctx.lineTo(car.width - 25, -45);
      ctx.lineTo(25, -45);
      ctx.closePath();
      ctx.fill();
      // Windows
      ctx.fillStyle = '#88CCFF';
      ctx.fillRect(25, -40, car.width - 50, 15);
    }
    // Wheels
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(20, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(car.width - 20, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    // Headlights
    if (car.headlights) {
      ctx.fillStyle = 'rgba(255,255,200,0.7)';
      ctx.beginPath();
      ctx.moveTo(car.width, -15);
      ctx.lineTo(car.width + 120, -35);
      ctx.lineTo(car.width + 120, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  // Draw a walker facing the viewer. Many of the drawing routines are
  // unchanged from the original version, but grouped logically and with
  // clear variable names. Movement sway and bounce add simple animation.
  const drawWalkerFront = (ctx: CanvasRenderingContext2D, w: Walker) => {
    ctx.save();
    ctx.translate(w.x, w.y);
    const sway = Math.sin(w.walkingFrame) * 5;
    const bounce = Math.abs(Math.sin(w.walkingFrame)) * 4;
    const scale = 0.8 + (w.y / 1000) * 0.4;
    ctx.scale(scale * w.widthMod, scale * w.heightMod);
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(sway * 0.01);
    // Compute leg offsets for walking animation
    const legLY = Math.sin(w.walkingFrame) > 0 ? -bounce : 0;
    const legRY = Math.sin(w.walkingFrame) < 0 ? -bounce : 0;
    // Outfit colours
    const topColor = w.topColor || w.color;
    const bottomColor = w.bottomColor || w.color;
    const shoeColor = w.shoeColor || '#111';
    // Draw body based on gender and outfit type
    if (w.gender === 'male') {
      if (w.outfitType === 'pants') {
        ctx.fillStyle = bottomColor;
        // Draw long slender legs for pants with narrower width.
        ctx.fillRect(-7, -25 + legLY, 5, 25);
        ctx.fillRect(2, -25 + legRY, 5, 25);
      } else {
        // shorts: draw shorts and bare legs
        ctx.fillStyle = bottomColor;
        ctx.fillRect(-12, -40 - bounce, 24, 15);
        ctx.fillStyle = w.skinColor;
        // Slender bare legs for shorts
        ctx.fillRect(-6, -25 + legLY, 4, 25);
        ctx.fillRect(2, -25 + legRY, 4, 25);
      }
      // Shoes
      ctx.fillStyle = shoeColor;
      // Shoes slightly narrower to match slender legs
      ctx.beginPath();
      ctx.ellipse(-6, legLY, 5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(6, legRY, 5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Torso / shirt
      ctx.fillStyle = topColor;
      ctx.fillRect(-14, -55 - bounce, 28, 30);
      if (w.hairColor === '#000000') {
        ctx.fillStyle = '#AA0000';
        ctx.beginPath();
        ctx.moveTo(0, -55 - bounce);
        ctx.lineTo(-3, -35 - bounce);
        ctx.lineTo(3, -35 - bounce);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(-1, -55 - bounce, 2, 30);
      }
      // Arms matching shirt
      ctx.strokeStyle = topColor;
      // Thinner arms to resemble slender bodies
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      const armSway = Math.sin(w.walkingFrame) * 10;
      ctx.beginPath();
      ctx.moveTo(-14, -50 - bounce);
      ctx.lineTo(-20, -30 - bounce + armSway);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(14, -50 - bounce);
      ctx.lineTo(20, -30 - bounce - armSway);
      ctx.stroke();
      // Hands
      ctx.fillStyle = w.skinColor;
      ctx.beginPath();
      ctx.arc(-20, -30 - bounce + armSway, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(20, -30 - bounce - armSway, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Female
      if (w.outfitType === 'dress') {
        ctx.fillStyle = topColor;
        ctx.beginPath();
        ctx.moveTo(-12, -55 - bounce);
        ctx.lineTo(12, -55 - bounce);
        ctx.lineTo(20, -25 - bounce);
        ctx.lineTo(-20, -25 - bounce);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = w.skinColor;
        // Slender legs for dress: narrower width
        ctx.fillRect(-5, -25 + legLY, 4, 25);
        ctx.fillRect(1, -25 + legRY, 4, 25);
      } else {
        ctx.fillStyle = topColor;
        ctx.fillRect(-12, -55 - bounce, 24, 20);
        ctx.fillStyle = bottomColor;
        ctx.beginPath();
        ctx.moveTo(-12, -35 - bounce);
        ctx.lineTo(12, -35 - bounce);
        ctx.lineTo(18, -20 - bounce);
        ctx.lineTo(-18, -20 - bounce);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = w.skinColor;
        // Slender legs for skirt: narrower width
        ctx.fillRect(-5, -20 + legLY, 4, 20);
        ctx.fillRect(1, -20 + legRY, 4, 20);
      }
      // Shoes
      ctx.fillStyle = shoeColor;
      ctx.beginPath();
      ctx.ellipse(-5, legLY, 4.5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(5, legRY, 4.5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Arms matching top
      ctx.strokeStyle = topColor;
      // Thinner arms for feminine characters
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      const armSway = Math.sin(w.walkingFrame) * 10;
      ctx.beginPath();
      ctx.moveTo(-12, -50 - bounce);
      ctx.lineTo(-18, -30 - bounce + armSway);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, -50 - bounce);
      ctx.lineTo(18, -30 - bounce - armSway);
      ctx.stroke();
      // Hands
      ctx.fillStyle = w.skinColor;
      ctx.beginPath();
      ctx.arc(-18, -30 - bounce + armSway, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(18, -30 - bounce - armSway, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Necklace
      if (w.accessory === 'necklace') {
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -55 - bounce, 8, 0, Math.PI);
        ctx.stroke();
      }
    }
    // Head
    ctx.fillStyle = w.skinColor;
    ctx.beginPath();
    ctx.arc(0, -65 - bounce, 16, 0, Math.PI * 2);
    ctx.fill();
    // Beard
    if (w.accessory === 'beard') {
      ctx.fillStyle = w.hairColor;
      ctx.beginPath();
      ctx.arc(0, -62 - bounce, 16, 0, Math.PI);
      ctx.fill();
    }
    // Face / eyes
    ctx.fillStyle = '#222';
    if (w.accessory === 'glasses') {
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-5, -66 - bounce, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(5, -66 - bounce, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-1, -66 - bounce);
      ctx.lineTo(1, -66 - bounce);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-5, -66 - bounce, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(5, -66 - bounce, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Mouth
    ctx.strokeStyle = '#222';
    if (mode !== 'aim') {
      ctx.beginPath();
      ctx.arc(0, -60 - bounce, 5, 0, Math.PI, false);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, -58 - bounce, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Hair
    ctx.fillStyle = w.hairColor;
    const hy = -68 - bounce;
    switch (w.hairStyle) {
      case 'bald':
        ctx.beginPath();
        ctx.arc(-16, hy + 5, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(16, hy + 5, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'spikey':
        ctx.beginPath();
        ctx.moveTo(-14, hy);
        ctx.lineTo(0, hy - 17);
        ctx.lineTo(14, hy);
        ctx.fill();
        break;
      case 'afro':
        ctx.beginPath();
        ctx.arc(0, hy - 5, 20, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'parted':
        ctx.beginPath();
        ctx.arc(0, hy, 16, Math.PI, 0);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, hy - 5);
        ctx.lineTo(12, hy + 5);
        ctx.stroke();
        break;
      case 'long':
        ctx.beginPath();
        ctx.arc(0, hy, 16, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(-18, hy, 36, 40);
        break;
      case 'ponytail':
        ctx.beginPath();
        ctx.arc(0, hy, 16, Math.PI, 0);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(14, hy + 5, 5, 10, 0.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'bob':
        ctx.beginPath();
        ctx.arc(0, hy, 16, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(-17, hy, 34, 20);
        break;
      case 'short':
      default:
        ctx.beginPath();
        ctx.arc(0, hy, 16, Math.PI, 0);
        ctx.fill();
        break;
    }
    // Name label
    ctx.font = 'bold 14px Segoe UI, Arial';
    const text = w.name.length > 20 ? w.name.substring(0, 18) + '...' : w.name;
    const tm = ctx.measureText(text);
    const tw = tm.width + 16;
    ctx.fillStyle = COLORS.textBg;
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -100 - bounce, tw, 20, 6);
    ctx.fill();
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, -85 - bounce);
    ctx.restore();
  };

  // Draw an angel sprite. Angels have wings, a halo and a white robe. A
  // subtle bobbing effect is applied based on the current time to give
  // them a floating appearance. The PDF name is displayed beneath
  // the sprite with ellipsis if too long.
  const drawAngel = (ctx: CanvasRenderingContext2D, a: Angel) => {
    ctx.save();
    // Apply bobbing based on timestamp and angel position for variety
    const bob = Math.sin(Date.now() / 500 + a.x) * 5;
    ctx.translate(a.x, a.y + bob);
    // Wings
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.ellipse(-14, -20, 12, 8, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(14, -20, 12, 8, 0.4, 0, Math.PI * 2);
    ctx.fill();
    // Robe
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(10, -10);
    ctx.lineTo(20, 20);
    ctx.lineTo(-20, 20);
    ctx.closePath();
    ctx.fill();
    // Head
    ctx.fillStyle = '#FFF8DC';
    ctx.beginPath();
    ctx.arc(0, -20, 8, 0, Math.PI * 2);
    ctx.fill();
    // Halo
    ctx.strokeStyle = 'rgba(255,255,200,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -30, 12, 0, Math.PI * 2);
    ctx.stroke();
    // Name label
    ctx.font = 'bold 12px Segoe UI, Arial';
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    const display = a.name.length > 15 ? a.name.substring(0, 12) + '...' : a.name;
    ctx.fillText(display, 0, 40);
    ctx.restore();
  };

  // Purchase a store item if the player has enough money. After
  // purchasing, the item is removed from the daily store and added to
  // the inventory. The player's money is deducted accordingly. The
  // inventory is displayed in the store panel.
  const handlePurchase = (item: StoreItem) => {
    if (money < item.price) return;
    setMoney((prev) => prev - item.price);
    setInventory((prev) => [...prev, item]);
    setStoreItems((prev) => prev.filter((i) => i.id !== item.id));
  };

  // Initial setup and game loop. When the component mounts we load
  // any saved walkers, spawn some cars, attach event listeners and
  // kick off the animation frame. Cleanup removes listeners. Because
  // this effect has an empty dependency array, it only runs once.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          walkersRef.current = parsed.map((w: any) => {
            // Provide sensible defaults for new outfit fields. Use the
            // existing colour as the top and bottom colour if available.
            const defaultColour = w.color || `hsl(${Math.random() * 360}, 65%, 45%)`;
            const defaultOutfit = w.outfitType || (w.gender === 'female' ? 'dress' : 'pants');
            return {
              ...w,
              targetX: w.targetX || w.x,
              state: 'walking',
              skinColor: w.skinColor || SKIN_TONES[0],
              hairStyle: w.hairStyle || 'short',
              accessory: w.accessory || 'none',
              hairColor: w.hairColor || '#000000',
              heightMod: w.heightMod || 1,
              widthMod: w.widthMod || 1,
              outfitType: defaultOutfit,
              topColor: w.topColor || defaultColour,
              bottomColor: w.bottomColor || defaultColour,
              shoeColor: w.shoeColor || defaultColour,
            };
          });
          setCount(parsed.length);
        }
      } catch (e) {
        console.error('Erro no save', e);
      }
    }
    // Load inventory from localStorage
    const invSaved = localStorage.getItem('inventory');
    if (invSaved) {
      try {
        const invParsed = JSON.parse(invSaved);
        if (Array.isArray(invParsed)) {
          setInventory(invParsed);
        }
      } catch (e) {
        console.error('Erro ao ler inventário', e);
      }
    }
    // Load persistent statistics: money, kills and medals. If values
    // exist in localStorage they are parsed into numbers. Missing
    // entries leave the current state unchanged.
    const mVal = localStorage.getItem('money');
    const kVal = localStorage.getItem('kills');
    const mdVal = localStorage.getItem('medals');
    if (mVal !== null && !isNaN(parseInt(mVal, 10))) {
      setMoney(parseInt(mVal, 10));
    }
    if (kVal !== null && !isNaN(parseInt(kVal, 10))) {
      setKills(parseInt(kVal, 10));
    }
    if (mdVal !== null && !isNaN(parseInt(mdVal, 10))) {
      setMedals(parseInt(mdVal, 10));
    }
    for (let i = 0; i < 10; i++) spawnCar(Math.random() * 2000);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('wheel', handleWheel, { passive: false });
    requestRef.current = requestAnimationFrame(gameLoop);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('wheel', handleWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Core game loop. This runs on every animation frame and performs
  // updating and rendering. Most of the logic from the original version
  // remains, but sky rendering has been improved with a gradient and
  // a sun. Cars and walkers are updated and drawn, and particles are
  // simulated. The camera smoothly interpolates toward its target.
  const gameLoop = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx && containerRef.current) {
      if (
        canvas.width !== containerRef.current.clientWidth ||
        canvas.height !== containerRef.current.clientHeight
      ) {
        canvas.width = containerRef.current.clientWidth;
        canvas.height = containerRef.current.clientHeight;
      }
      const W = canvas.width;
      const H = canvas.height;
      if (bloodOverlay > 0) setBloodOverlay((b) => Math.max(0, b - 0.02));
      const currentWorldW = Math.max(W, walkersRef.current.length * 100 + 800);
      if (keysRef.current['ArrowRight'] || keysRef.current['KeyD']) cameraRef.current.targetX += 20;
      if (keysRef.current['ArrowLeft'] || keysRef.current['KeyA']) cameraRef.current.targetX -= 20;
      cameraRef.current.targetX = Math.max(0, Math.min(cameraRef.current.targetX, currentWorldW - W));
      cameraRef.current.x += (cameraRef.current.targetX - cameraRef.current.x) * 0.1;
      const camX = cameraRef.current.x;
      if (shake > 0) setShake((s) => Math.max(0, s - 1));
      const shakeX = (Math.random() - 0.5) * shake;
      const shakeY = (Math.random() - 0.5) * shake;
      ctx.save();
      ctx.translate(-camX + shakeX, shakeY);
      // Sky gradient and sun
      const groundY = H * 0.55;
      const skyGrad = ctx.createLinearGradient(camX, 0, camX, groundY);
      skyGrad.addColorStop(0, COLORS.skyTop);
      skyGrad.addColorStop(1, COLORS.skyBottom);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(camX, 0, W, groundY);
      // Draw sun
      const sunX = camX + W - 150;
      const sunY = groundY * 0.3;
      const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 60);
      sunGrad.addColorStop(0, 'rgba(255,250,200,0.9)');
      sunGrad.addColorStop(1, 'rgba(255,250,200,0)');
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 60, 0, Math.PI * 2);
      ctx.fill();
      // Buildings
      const startBuilding = Math.floor(camX / 250) - 2;
      const endBuilding = Math.floor((camX + W) / 250) + 2;
      for (let i = startBuilding; i < endBuilding; i++) {
        const bx = i * 250;
        // Regular building rendering only. The store showcase is drawn
        // separately at the centre of the view after this loop.
        const seed = Math.sin(i * 999);
        const bHeight = 300 + Math.abs(seed) * 400;
        const bColor = COLORS.building[Math.abs(Math.floor(seed * 10)) % COLORS.building.length];
        ctx.fillStyle = bColor;
        ctx.fillRect(bx, groundY - bHeight, 250, bHeight + 200);
        ctx.fillStyle = seed > 0.1 ? '#FDFD96' : '#222';
        for (let wy = groundY - bHeight + 30; wy < groundY; wy += 60) {
          if (Math.sin(wy * i) > -0.4) {
            ctx.fillRect(bx + 40, wy, 50, 40);
            ctx.fillRect(bx + 140, wy, 50, 40);
          }
        }
      }
      // Draw the store showcase centred in the view. This glass building
      // overlays the regular buildings and remains centred as the camera pans.
      {
        const storeHeight = 450;
        const sbX = camX + W / 2 - 125;
        // Base glass building with slight glow: fill with semi-transparent colour
        ctx.fillStyle = 'rgba(230, 240, 255, 0.4)';
        ctx.fillRect(sbX, groundY - storeHeight, 250, storeHeight + 200);
        // Outline to make the showcase radiant
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 3;
        ctx.strokeRect(sbX, groundY - storeHeight, 250, storeHeight + 200);
        // Display panel inside the building
        const dispX = sbX + 25;
        const dispY = groundY - storeHeight + 80;
        const dispW = 200;
        const dispH = storeHeight - 160;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(dispX, dispY, dispW, dispH);
        // Draw purchased items in rows
        const cols = 3;
        const rows = Math.max(1, Math.ceil(inventory.length / cols));
        const cellW = dispW / cols;
        const cellH = dispH / rows;
        inventory.forEach((item, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const x = dispX + col * cellW + cellW * 0.1;
          const y = dispY + row * cellH + cellH * 0.1;
          const w = cellW * 0.8;
          const h = cellH * 0.8;
          const img = imageCache[item.id];
          if (img && img.complete) {
            ctx.drawImage(img, x, y, w, h);
          } else {
            const hue = (item.id.length * 53) % 360;
            ctx.fillStyle = `hsl(${hue}, 60%, 60%)`;
            ctx.beginPath();
            ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        // Frame around the display
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 2;
        ctx.strokeRect(dispX, dispY, dispW, dispH);
        // Label for the store
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.font = 'bold 16px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Vitrine', sbX + 125, dispY - 10);
      }
      // Road
      ctx.fillStyle = COLORS.road;
      ctx.fillRect(camX - 100, groundY, W + 200, H - groundY);
      ctx.fillStyle = '#FFD700';
      ctx.globalAlpha = 0.8;
      const dashStart = Math.floor(camX / 200) * 200;
      for (let dash = dashStart; dash < camX + W + 200; dash += 200) {
        ctx.fillRect(dash, groundY + 130, 100, 8);
      }
      ctx.globalAlpha = 1.0;
      // Cars
      carsRef.current.forEach((car) => {
        car.x += car.speed;
        if (car.x > camX + W + 500) {
          car.x = camX - 800 - Math.random() * 600;
          car.color = `hsl(${Math.random() * 360}, 70%, 50%)`;
          car.speed = 4 + Math.random() * 6;
          car.headlights = Math.random() > 0.5;
        }
        if (car.x < camX - 1000) car.x = camX - 200;
        drawCar(ctx, car);
      });
      // Sidewalk
      const sidewalkTop = groundY + 160;
      ctx.fillStyle = COLORS.sidewalk;
      ctx.fillRect(camX - 100, sidewalkTop, W + 200, H - sidewalkTop);
      ctx.strokeStyle = '#666';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const tileStart = Math.floor(camX / 100) * 100;
      for (let tile = tileStart; tile < camX + W + 100; tile += 100) {
        ctx.moveTo(tile, sidewalkTop);
        ctx.lineTo(tile, H);
      }
      ctx.stroke();
      // Walkers
      const walkTop = sidewalkTop + 10;
      const walkBottom = H - 20;
      walkersRef.current.forEach((w, i) => {
        if (Math.random() < 0.005) {
          const moveDir = Math.random() > 0.5 ? 1 : -1;
          w.targetX = w.x + moveDir * (300 + Math.random() * 900);
          w.state = 'walking';
        }
        if (w.state === 'walking') {
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 10) {
            w.vx += Math.sign(dx) * 0.1;
          } else {
            w.vx *= 0.8;
          }
        }
        // Chance to initiate road crossing. When not already crossing,
        // walkers occasionally decide to traverse from one sidewalk to
        // the other. We choose a targetY on the opposite side of the
        // street based on the current vertical position.
        if (!w.crossing && Math.random() < 0.002) {
          w.crossing = true;
          const midpoint = (walkTop + walkBottom) / 2;
          w.targetY = w.y < midpoint ? walkBottom : walkTop;
        }
        // Apply vertical acceleration towards the crossing target
        if (w.crossing && w.targetY !== undefined) {
          const dy = w.targetY - w.y;
          w.vy += Math.sign(dy) * 0.1;
          // Cancel random vertical wobble while crossing
        } else {
          // Natural vertical wobble when walking
          if (Math.random() < 0.02) w.vy += (Math.random() - 0.5) * 0.5;
        }
        // Cap speeds
        w.vx = Math.max(-2.5, Math.min(2.5, w.vx));
        w.vy = Math.max(-1, Math.min(1, w.vy));
        w.x += w.vx;
        w.y += w.vy;
        // If crossing and close to the target, snap to sidewalk and end crossing
        if (w.crossing && w.targetY !== undefined && Math.abs(w.y - w.targetY) < 4) {
          w.y = w.targetY;
          w.vy = 0;
          w.crossing = false;
          w.targetY = undefined;
        }
        // Horizontal world limits and collisions remain the same
        if (w.x < 50) {
          w.x = 50;
          w.vx *= -1;
          w.targetX = w.x + 300;
        }
        if (w.x > currentWorldW - 50) {
          w.x = currentWorldW - 50;
          w.vx *= -1;
          w.targetX = w.x - 300;
        }
        // Vertical limits only bounce when not crossing; crossing walkers
        // should not bounce off the road boundaries until reaching a sidewalk.
        if (!w.crossing) {
          if (w.y < walkTop) {
            w.y = walkTop;
            w.vy *= -1;
          }
          if (w.y > walkBottom) {
            w.y = walkBottom;
            w.vy *= -1;
          }
        }
        for (let j = i + 1; j < walkersRef.current.length; j++) {
          const other = walkersRef.current[j];
          const dx = other.x - w.x;
          const dy = other.y - w.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 2500) {
            const angle = Math.atan2(dy, dx);
            const force = 0.05;
            w.vx -= Math.cos(angle) * force;
            w.vy -= Math.sin(angle) * force;
            other.vx += Math.cos(angle) * force;
            other.vy += Math.sin(angle) * force;
          }
        }
        if (Math.abs(w.vx) > 0.05 || Math.abs(w.vy) > 0.05) {
          w.walkingFrame += 0.3;
        }
        if (w.x > camX - 150 && w.x < camX + W + 150) {
          drawWalkerFront(ctx, w);
        }
      });

      // Angels update and rendering
      angelsRef.current.forEach((angel) => {
        if (angel.state === 'rising') {
          angel.y += angel.vy;
          // Gradually slow down the ascent
          angel.vy *= 0.9;
          // Once the ascent slows sufficiently, switch to hovering
          if (angel.vy > -0.3) {
            angel.vy = 0;
            angel.state = 'hovering';
          }
        }
        if (angel.x > camX - 150 && angel.x < camX + W + 150) {
          drawAngel(ctx, angel);
        }
      });
      // Particles
      particlesRef.current.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.5;
        p.life -= 0.015;
        p.rotation += p.rotSpeed;
        if (p.y > H - 10) {
          p.y = H - 10;
          p.vy *= -0.5;
          p.vx *= 0.8;
        }
        if (p.life > 0 && p.x > camX - 100 && p.x < camX + W + 100) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(p.scale, p.scale);
          if (p.type === 'bone') {
            ctx.fillStyle = '#EEEEEE';
            ctx.beginPath();
            ctx.moveTo(-6, -2);
            ctx.lineTo(6, -2);
            ctx.lineTo(6, 2);
            ctx.lineTo(-6, 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-7, -3, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-7, 3, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(7, -3, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(7, 3, 3, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.type === 'smoke') {
            ctx.fillStyle = `rgba(100, 100, 100, ${p.life * 0.5})`;
            ctx.beginPath();
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.type === 'light') {
            ctx.fillStyle = `rgba(255, 255, 255, ${p.life})`;
            ctx.beginPath();
            ctx.arc(0, 0, 5, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // blood
            ctx.fillStyle = `rgba(180, 0, 0, ${p.life})`;
            ctx.beginPath();
            ctx.arc(0, 0, 4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      });
      particlesRef.current = particlesRef.current.filter((p) => p.life > 0);
      ctx.restore();
      // Blood overlay
      if (bloodOverlay > 0) {
        ctx.save();
        ctx.fillStyle = `rgba(200, 0, 0, ${bloodOverlay * 0.5})`;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = `rgba(150, 0, 0, ${bloodOverlay})`;
        ctx.beginPath();
        ctx.arc(W * 0.2, H * 0.3, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(W * 0.8, H * 0.6, 50, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(W * 0.5, H * 0.5, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    requestRef.current = requestAnimationFrame(gameLoop);
  };

  // Upload PDFs and convert them into walkers. Each file becomes a
  // distinct character in the game world. The spawn position is based
  // on the current camera location so that new characters appear just
  // ahead of the player's view. IDs are randomly generated to avoid
  // collisions with existing entities.
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) {
      const newWalkers: Walker[] = [];
      const spawnXStart = Math.max(200, cameraRef.current.x + 300);
      Array.from(files).forEach((file, i) => {
        const gender = detectGender(file.name);
        // Determine outfit based on gender. Men randomly wear pants or
        // shorts; women randomly wear dresses or skirts. Top and bottom
        // colours are generated independently. When wearing a dress the
        // bottom colour is unused.
        let outfitType: 'pants' | 'shorts' | 'dress' | 'skirt';
        if (gender === 'male') {
          outfitType = Math.random() > 0.5 ? 'pants' : 'shorts';
        } else {
          outfitType = Math.random() > 0.5 ? 'dress' : 'skirt';
        }
        const randomColour = () => `hsl(${Math.random() * 360}, 65%, 45%)`;
        const topColor = randomColour();
        const bottomColor = randomColour();
        const shoeColor = randomColour();
        newWalkers.push({
          id: crypto.randomUUID(),
          name: file.name,
          x: spawnXStart + i * 120,
          y: 500 + Math.random() * 150,
          vx: 0,
          vy: 0,
          color: `hsl(${Math.random() * 360}, 65%, 45%)`,
          gender,
          skinColor: SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)],
          hairColor: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)],
          hairStyle: getRandomHair(gender),
          accessory: getRandomAccessory(gender),
          heightMod: 0.9 + Math.random() * 0.2,
          widthMod: 0.9 + Math.random() * 0.2,
          scale: 1,
          walkingFrame: Math.random() * 10,
          targetX: spawnXStart + i * 120,
          state: 'walking',
          outfitType,
          topColor,
          bottomColor,
          shoeColor,
        });
      });
      walkersRef.current = [...walkersRef.current, ...newWalkers];
      saveGame();
    }
    event.target.value = '';
  };

  // Reset the entire city. This clears all walkers and resets the
  // camera. Note that kills, money and medals are not affected by
  // clearing the city; they remain for the current session. The user
  // must confirm the action to avoid accidental loss of progress.
  const clearAll = () => {
    if (confirm('Resetar cidade?')) {
      walkersRef.current = [];
      cameraRef.current.targetX = 0;
      saveGame();
    }
  };

  return (
    <div
      className="flex flex-col h-screen w-full bg-slate-900 font-sans text-white overflow-hidden"
      ref={containerRef}
    >
      {/* Top UI: stats and controls */}
      <div className="absolute top-0 left-0 w-full p-4 z-20 pointer-events-none flex justify-between items-start">
        {/* Left column: counters */}
        <div className="flex flex-col gap-2 pointer-events-auto">
          {/* Population counter */}
          <div className="bg-black/70 backdrop-blur-md p-3 rounded-xl border border-white/10 shadow-xl flex items-center gap-3">
            <div className="bg-blue-600 p-2 rounded-lg">
              <Users size={20} />
            </div>
            <div>
              <p className="text-xs text-gray-400 font-bold uppercase">HABITANTES</p>
              <p className="text-xl font-bold font-mono">{count}</p>
            </div>
          </div>
          {count > 0 && (
            <div className="bg-black/50 p-2 rounded-lg text-xs text-center border border-white/5 animate-pulse flex items-center gap-2 justify-center">
              <ArrowLeftRight size={14} /> Setas ou Mouse para explorar a rua infinita
            </div>
          )}
          {/* Money counter */}
          <div className="bg-black/70 backdrop-blur-md p-3 rounded-xl border border-white/10 shadow-xl flex items-center gap-3">
            <div className="bg-green-600 p-2 rounded-lg">
              <DollarSign size={20} />
            </div>
            <div>
              <p className="text-xs text-gray-400 font-bold uppercase">DINHEIRO</p>
              <p className="text-xl font-bold font-mono">{money}</p>
            </div>
          </div>
          {/* Kills counter */}
          <div className="bg-black/70 backdrop-blur-md p-3 rounded-xl border border-white/10 shadow-xl flex items-center gap-3">
            <div className="bg-red-600 p-2 rounded-lg">
              <Crosshair size={20} />
            </div>
            <div>
              <p className="text-xs text-gray-400 font-bold uppercase">ABATIDOS</p>
              <p className="text-xl font-bold font-mono">{kills}</p>
            </div>
          </div>
          {/* Medals counter */}
          <div className="bg-black/70 backdrop-blur-md p-3 rounded-xl border border-white/10 shadow-xl flex items-center gap-3">
            <div className="bg-yellow-500 p-2 rounded-lg">
              <Medal size={20} />
            </div>
            <div>
              <p className="text-xs text-gray-400 font-bold uppercase">MEDALHAS</p>
              <p className="text-xl font-bold font-mono">{medals}</p>
            </div>
          </div>
        </div>
        {/* Right column: controls */}
        <div className="flex flex-wrap justify-end gap-2 pointer-events-auto max-w-2xl">
          <label className="cursor-pointer bg-green-600 hover:bg-green-500 text-white px-4 py-3 rounded-lg font-bold flex items-center gap-2 shadow-lg active:scale-95 transition-all">
            <input type="file" multiple accept=".pdf" className="hidden" onChange={handleFileUpload} />
            <Upload size={18} /> <span className="hidden sm:inline">Add PDFs</span>
          </label>
          <button
            onClick={() => setMode((m) => (m === 'view' ? 'aim' : 'view'))}
            className={`px-4 py-3 rounded-lg font-bold flex items-center gap-2 transition-all shadow-lg active:scale-95 ${
              mode === 'aim' ? 'bg-red-600 ring-2 ring-white animate-pulse' : 'bg-slate-700 hover:bg-slate-600'
            }`}
          >
            <Crosshair size={18} /> <span>{mode === 'aim' ? 'MIRAR' : 'Bazuca'}</span>
          </button>
          <div className="h-full w-px bg-white/20 mx-1"></div>
          <button onClick={downloadJSON} className="bg-blue-600 hover:bg-blue-500 p-3 rounded-lg" title="Baixar JSON">
            <Download size={18} />
          </button>
          <label className="cursor-pointer bg-blue-800 hover:bg-blue-700 p-3 rounded-lg flex items-center justify-center transition-colors" title="Carregar JSON">
            <input type="file" accept=".json" className="hidden" onChange={handleJsonUpload} />
            <FileUp size={18} />
          </label>
          <button onClick={clearAll} className="bg-red-900/80 hover:bg-red-700 p-3 rounded-lg" title="Reset">
            <Trash2 size={18} />
          </button>
          <button
            onClick={() => setStoreOpen((open) => !open)}
            className={`p-3 rounded-lg ${storeOpen ? 'bg-purple-600 ring-2 ring-white' : 'bg-purple-700 hover:bg-purple-600'} transition-colors`}
            title="Abrir loja"
          >
            <ShoppingBag size={18} />
          </button>
        </div>
      </div>
      {/* Store panel overlay */}
      {storeOpen && (
        <div className="absolute right-0 top-20 z-30 bg-black/80 p-4 rounded-l-xl shadow-xl border border-white/10 pointer-events-auto w-80 max-h-[80vh] overflow-y-auto">
          <h2 className="text-lg font-bold mb-2 flex items-center gap-2">
            <ShoppingBag size={20} /> Loja de Luxo
          </h2>
          {storeItems.map((item) => (
            <div key={item.id} className="flex justify-between items-center bg-black/40 p-2 rounded-lg mb-2">
              <div className="flex items-center gap-2">
                {item.image && (
                  <img
                    src={item.image}
                    alt={item.name}
                    className="w-8 h-8 object-contain rounded"
                  />
                )}
                <div>
                  <p className="font-semibold">{item.name}</p>
                  <p className="text-sm text-gray-400">R$ {item.price}</p>
                </div>
              </div>
              <button
                disabled={money < item.price}
                onClick={() => handlePurchase(item)}
                className={`px-2 py-1 rounded text-sm font-bold ${
                  money < item.price ? 'bg-gray-600 cursor-not-allowed' : 'bg-green-600 hover:bg-green-500'
                }`}
              >
                Comprar
              </button>
            </div>
          ))}
          <h3 className="mt-4 mb-2 font-bold flex items-center gap-2">
            <Medal size={18} /> Inventário
          </h3>
          {inventory.length === 0 && <p className="text-sm text-gray-400">Nenhum item comprado.</p>}
          {inventory.map((item, idx) => (
            <div key={idx} className="flex items-center gap-2 text-sm">
              {item.image && (
                <img
                  src={item.image}
                  alt={item.name}
                  className="w-6 h-6 object-contain rounded"
                />
              )}
              <span>{item.name}</span>
            </div>
          ))}
        </div>
      )}
      {/* Empty city prompt */}
      {count === 0 && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none z-0 opacity-60">
          <div className="bg-black/40 p-8 rounded-3xl backdrop-blur-sm border border-white/10">
            <AlertCircle size={64} className="mx-auto mb-4 text-blue-300" />
            <h1 className="text-3xl font-bold mb-2">Rua Vazia</h1>
            <p className="text-gray-300">Faça upload de arquivos PDF para popular.</p>
          </div>
        </div>
      )}
      {/* Game canvas */}
      <canvas
        ref={canvasRef}
        className={`w-full h-full block touch-none ${
          mode === 'aim' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        onMouseMove={handleMouseMove}
        onClick={handleCanvasClick}
      />
    </div>
  );
}