import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, menuItemsTable } from "@workspace/db";
import {
  ListMenuResponse,
  UpdateMenuAvailabilityBody,
  UpdateMenuAvailabilityParams,
  UpdateMenuAvailabilityResponse,
} from "@workspace/api-zod";
import { z } from "zod";
import { requireAdmin } from "../lib/admin-auth";
import {
  checkStorageBucketAccess,
  detectMenuImageContentType,
  getSupabaseProjectHostname,
  MAX_MENU_IMAGE_BYTES,
  resolveMenuBucketName,
  uploadMenuImage,
} from "../lib/menu-image-upload";

const router: IRouter = Router();

const seedMenu: Array<typeof menuItemsTable.$inferInsert> = [
  {
    id: "vegetable-samosa-platter",
    name: "Vegetable Samosa Platter",
    category: "Starters",
    description:
      "Crisp pastry parcels served with bright herb and chilli dips.",
    price: 1800,
    image:
      "https://images.unsplash.com/photo-1601050690117-94f5f6fa8bd7?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["5 pcs", "10 pcs"],
        prices: { "5 pcs": 0, "10 pcs": 1400 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "suya",
    name: "Chargrilled Steak Plate",
    category: "Grills",
    description:
      "Sliced chargrilled beef with roasted vegetables and a savoury house glaze.",
    price: 4200,
    image:
      "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Style",
        values: ["Classic", "Peppercorn"],
        prices: { Classic: 0, Peppercorn: 500 },
      },
      {
        label: "Portion",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1800 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "egusi-soup",
    name: "Crispy Samosas",
    category: "Starters",
    description:
      "Golden pastry triangles with a savoury filling and fresh dipping sauces.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Filling",
        values: ["Chicken", "Vegetable"],
        prices: { Chicken: 0, Vegetable: 0 },
      },
      {
        label: "Portion",
        values: ["4 pcs", "8 pcs"],
        prices: { "4 pcs": 0, "8 pcs": 1400 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "efo-riro",
    name: "Vegetable Fried Rice",
    category: "Rice & Bowls",
    description:
      "Wok-tossed rice with seasonal vegetables, herbs and a savoury finish.",
    price: 5600,
    image:
      "https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Protein",
        values: ["Chicken", "Beef", "Shrimp", "Plain"],
        prices: { Chicken: 0, Beef: 200, Shrimp: 1000, Plain: -1200 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "ofada-rice",
    name: "Shrimp Paella",
    category: "Rice & Bowls",
    description:
      "Saffron rice with shrimp, peppers and a bright citrus finish.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Style",
        values: ["Classic", "Extra shrimp"],
        prices: { Classic: 0, "Extra shrimp": 1200 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "amala-gbegiri",
    name: "Steamed Basmati Rice",
    category: "Rice & Bowls",
    description: "Light, fluffy rice served with your choice of house topping.",
    price: 5600,
    image:
      "https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Topping",
        values: ["Chicken", "Beef", "Vegetable"],
        prices: { Chicken: 0, Beef: 200, Vegetable: 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "jollof-rice",
    name: "Tomato Rice Bowl",
    category: "Rice & Bowls",
    description:
      "Fragrant rice in a rich tomato base with herbs and your choice of protein.",
    price: 4800,
    image:
      "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Protein",
        values: ["Chicken", "Beef", "Turkey", "Plain"],
        prices: { Chicken: 0, Beef: 200, Turkey: 1000, Plain: -1200 },
      },
      {
        label: "Heat",
        values: ["Mild", "Hot", "Extra hot"],
        prices: { Mild: 0, Hot: 0, "Extra hot": 0 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "fried-rice",
    name: "Egg Fried Rice",
    category: "Rice & Bowls",
    description: "Wok-tossed rice with egg, vegetables and savoury aromatics.",
    price: 4800,
    image:
      "https://images.unsplash.com/photo-1534939561126-855b8675edd7?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Protein",
        values: ["Chicken", "Beef", "Turkey", "Plain"],
        prices: { Chicken: 0, Beef: 200, Turkey: 1000, Plain: -1200 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "coconut-rice",
    name: "Coconut Rice Bowl",
    category: "Rice & Bowls",
    description:
      "Fragrant rice with coconut, herbs and a gentle citrus finish.",
    price: 5000,
    image:
      "https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Protein",
        values: ["Chicken", "Beef", "Turkey", "Plain"],
        prices: { Chicken: 0, Beef: 200, Turkey: 1000, Plain: -1200 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "grilled-chicken",
    name: "Herb-Grilled Chicken",
    category: "Grills",
    description:
      "Tender chicken with rosemary, lemon and a glossy house marinade.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1532550907401-a500c9a57435?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Finish",
        values: ["Classic", "Pepper glaze"],
        prices: { Classic: 0, "Pepper glaze": 500 },
      },
      {
        label: "Portion",
        values: ["Quarter", "Half"],
        prices: { Quarter: 0, Half: 4500 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "peppered-beef",
    name: "Peppercorn Beef",
    category: "Grills",
    description:
      "Tender beef with cracked pepper, greens and a glossy pan sauce.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1559847844-5315695dadae?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Finish",
        values: ["Classic", "Extra pepper"],
        prices: { Classic: 0, "Extra pepper": 400 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "asun",
    name: "Garlic Pepper Steak Bites",
    category: "Grills",
    description:
      "Smoky steak bites tossed with garlic, peppers and spring onions.",
    price: 6200,
    image:
      "https://images.unsplash.com/photo-1600891964599-f61ba0e24092?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Finish",
        values: ["Classic", "Extra pepper"],
        prices: { Classic: 0, "Extra pepper": 400 },
      },
      {
        label: "Portion",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1800 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "pepper-soup",
    name: "Roasted Vegetable Bowl",
    category: "Rice & Bowls",
    description:
      "Seasonal roasted vegetables, grains and a bright house dressing.",
    price: 5200,
    image:
      "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Base",
        values: ["Basmati", "Quinoa"],
        prices: { Basmati: 0, Quinoa: 700 },
      },
      {
        label: "Dressing",
        values: ["Herb", "Chilli"],
        prices: { Herb: 0, Chilli: 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "nkwobi",
    name: "Crispy Chicken Bites",
    category: "Starters",
    description: "Golden bite-size chicken with a warm, glossy dipping sauce.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Sauce",
        values: ["Herb", "Chilli"],
        prices: { Herb: 0, Chilli: 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "fried-plantain",
    name: "Mediterranean Side Plate",
    category: "Sides",
    description: "Roasted vegetables, greens and bright pickled accents.",
    price: 1800,
    image:
      "https://images.unsplash.com/photo-1599020792689-9fde458e7e17?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "moin-moin",
    name: "Samosa & Dip Platter",
    category: "Starters",
    description: "Golden pastry bites with fresh herb and chilli dips.",
    price: 2200,
    image:
      "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "chapman",
    name: "Citrus Sunset",
    category: "Drinks",
    description: "A bright citrus cooler with a sparkling finish.",
    price: 2200,
    image:
      "https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "zobo",
    name: "Berry Lime Cooler",
    category: "Drinks",
    description: "A chilled berry and lime cooler with a fresh citrus finish.",
    price: 1500,
    image:
      "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "soft-drink-water",
    name: "Classic Lemon Fizz",
    category: "Drinks",
    description: "A chilled lemon soda served bright and refreshing.",
    price: 800,
    image:
      "https://images.unsplash.com/photo-1536935338788-846bb9981813?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "puff-puff",
    name: "Chocolate Fudge Cake Slice",
    category: "Desserts",
    description:
      "A soft chocolate sponge layered with rich fudge and finished for sharing.",
    price: 1800,
    image:
      "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "creamy-chicken-pasta",
    name: "Creamy Chicken Pasta",
    category: "Pasta & Noodles",
    description:
      "Tender chicken and pasta tossed in a silky, herb-flecked cream sauce.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1200 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "firecracker-chicken-wings",
    name: "Firecracker Chicken Wings",
    category: "Starters",
    description:
      "Crisp wings tossed in a sticky chilli glaze with a cool house dip.",
    price: 5200,
    image:
      "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["6 pcs", "12 pcs"],
        prices: { "6 pcs": 0, "12 pcs": 1800 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "debite-smash-burger",
    name: "De-Bite Smash Burger",
    category: "Burgers",
    description:
      "A seared beef patty, melting cheese, crisp lettuce and house sauce.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Add-on",
        values: ["Classic", "Extra cheese"],
        prices: { Classic: 0, "Extra cheese": 500 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "seafood-noodle-bowl",
    name: "Seafood Noodle Bowl",
    category: "Pasta & Noodles",
    description:
      "Springy noodles with prawns, greens and a warming savoury broth.",
    price: 6200,
    image:
      "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Heat",
        values: ["Mild", "Hot"],
        prices: { Mild: 0, Hot: 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "grilled-fish-plate",
    name: "Grilled Fish Plate",
    category: "Grills",
    description:
      "A delicately grilled fish fillet with fresh greens and bright citrus.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1516684732162-798a0062be99?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Finish",
        values: ["Herb butter", "Pepper glaze"],
        prices: { "Herb butter": 0, "Pepper glaze": 400 },
      },
    ],
    available: true,
    featured: true,
  },
  {
    id: "garden-salad-bowl",
    name: "Garden Salad Bowl",
    category: "Sides",
    description:
      "Crunchy market greens, ripe vegetables and a light citrus dressing.",
    price: 3200,
    image:
      "https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Add-on",
        values: ["Garden", "Grilled chicken"],
        prices: { Garden: 0, "Grilled chicken": 1800 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "pepper-chicken-flatbread",
    name: "Pepper Chicken Flatbread",
    category: "Pizza & Flatbreads",
    description:
      "A crisp flatbread topped with spiced chicken, peppers and melted cheese.",
    price: 5500,
    image:
      "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Size",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1500 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "double-beef-burger",
    name: "Double Beef Burger",
    category: "Burgers",
    description:
      "Two juicy beef patties layered with cheddar, pickles and house relish.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1565299507177-b0ac66763828?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "roasted-vegetable-pasta",
    name: "Roasted Vegetable Pasta",
    category: "Pasta & Noodles",
    description:
      "Pasta with sweet roasted vegetables, fresh herbs and a tomato finish.",
    price: 4800,
    image:
      "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1000 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "suya-flatbread",
    name: "Suya Flatbread",
    category: "Pizza & Flatbreads",
    description:
      "A golden flatbread with smoky suya-spiced beef, onions and herbs.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: true,
  },
  {
    id: "classic-margherita-pizza",
    name: "Classic Margherita Pizza",
    category: "Pizza & Flatbreads",
    description:
      "A crisp, golden pizza topped with tomato, mozzarella and fresh basil.",
    price: 6200,
    image:
      "https://images.unsplash.com/photo-1571407970349-bc81e7e96d47?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Size",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1800 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "spicy-tuna-sushi-rolls",
    name: "Spicy Tuna Sushi Rolls",
    category: "Starters",
    description:
      "Fresh tuna and seasoned rice rolled with a gentle chilli kick.",
    price: 7200,
    image:
      "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["6 pcs", "12 pcs"],
        prices: { "6 pcs": 0, "12 pcs": 2400 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "thai-coconut-curry",
    name: "Thai Coconut Curry",
    category: "Rice & Bowls",
    description:
      "A fragrant coconut curry with vegetables, fresh herbs and steamed rice.",
    price: 6500,
    image:
      "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Protein",
        values: ["Chicken", "Vegetable"],
        prices: { Chicken: 0, Vegetable: 0 },
      },
      {
        label: "Heat",
        values: ["Mild", "Hot"],
        prices: { Mild: 0, Hot: 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "crispy-fish-tacos",
    name: "Crispy Fish Tacos",
    category: "Starters",
    description:
      "Crispy fish, crunchy slaw and bright salsa tucked into warm tortillas.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1551504734-5ee1c4a1479b?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["2 tacos", "3 tacos"],
        prices: { "2 tacos": 0, "3 tacos": 1600 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "beef-lasagna",
    name: "Slow-Baked Beef Lasagna",
    category: "Pasta & Noodles",
    description:
      "Layers of pasta, rich beef ragù and bubbling cheese, baked until golden.",
    price: 6800,
    image:
      "https://images.unsplash.com/photo-1574894709920-11b28e7367e3?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Portion",
        values: ["Regular", "Large"],
        prices: { Regular: 0, Large: 1700 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "lemon-herb-salmon",
    name: "Lemon Herb Salmon",
    category: "Grills",
    description: "Grilled salmon with lemon, garden herbs and seasonal greens.",
    price: 8200,
    image:
      "https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=900&q=85",
    options: [
      {
        label: "Side",
        values: ["Seasonal greens", "Steamed rice"],
        prices: { "Seasonal greens": 0, "Steamed rice": 0 },
      },
    ],
    available: true,
    featured: false,
  },
  {
    id: "classic-tiramisu",
    name: "Classic Tiramisu",
    category: "Desserts",
    description:
      "Espresso-soaked layers with mascarpone cream and a dusting of cocoa.",
    price: 3200,
    image:
      "https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
  {
    id: "blueberry-cheesecake",
    name: "Blueberry Cheesecake",
    category: "Desserts",
    description:
      "Creamy baked cheesecake finished with a bright blueberry topping.",
    price: 3000,
    image:
      "https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: false,
  },
];

let seedPromise: Promise<void> | undefined;

async function seedMenuItems(): Promise<void> {
  await db
    .insert(menuItemsTable)
    .values(seedMenu)
    .onConflictDoUpdate({
      target: menuItemsTable.id,
      set: {
        name: sql`excluded.name`,
        category: sql`excluded.category`,
        description: sql`excluded.description`,
        price: sql`excluded.price`,
        image: sql`excluded.image`,
        options: sql`excluded.options`,
        featured: sql`excluded.featured`,
      },
    });
}

function ensureMenuSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedMenuItems().catch((error: unknown) => {
      seedPromise = undefined;
      throw error;
    });
  }

  return seedPromise;
}

const MENU_CACHE_TTL_MS = 5 * 60_000;

async function loadMenuItems() {
  await ensureMenuSeed();
  const items = await db
    .select()
    .from(menuItemsTable)
    .where(eq(menuItemsTable.deleted, false));

  return ListMenuResponse.parse(items);
}

type MenuItems = Awaited<ReturnType<typeof loadMenuItems>>;
let cachedMenuItems: MenuItems | undefined;
let menuCacheExpiresAt = 0;
let menuCacheVersion = 0;
let menuLoadPromise: Promise<MenuItems> | undefined;

function getMenuItems(): Promise<MenuItems> {
  if (cachedMenuItems && Date.now() < menuCacheExpiresAt) {
    return Promise.resolve(cachedMenuItems);
  }

  if (!menuLoadPromise) {
    const cacheVersion = menuCacheVersion;
    let request: Promise<MenuItems>;
    request = loadMenuItems()
      .then((items) => {
        if (cacheVersion === menuCacheVersion) {
          cachedMenuItems = items;
          menuCacheExpiresAt = Date.now() + MENU_CACHE_TTL_MS;
        }
        return items;
      })
      .finally(() => {
        if (menuLoadPromise === request) {
          menuLoadPromise = undefined;
        }
      });
    menuLoadPromise = request;
  }

  return menuLoadPromise;
}

export async function warmMenuCache(): Promise<void> {
  await getMenuItems();
}

router.get("/menu", async (req, res): Promise<void> => {
  res.json(await getMenuItems());
});

router.patch("/menu/:id/availability", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateMenuAvailabilityParams.safeParse(req.params);
  const body = UpdateMenuAvailabilityBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid menu availability request" });
    return;
  }

  const [updated] = await db
    .update(menuItemsTable)
    .set({ available: body.data.available })
    .where(eq(menuItemsTable.id, params.data.id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }

  menuCacheVersion += 1;
  menuLoadPromise = undefined;
  if (cachedMenuItems && Date.now() < menuCacheExpiresAt) {
    cachedMenuItems = cachedMenuItems.map((item) =>
      item.id === updated.id ? { ...item, available: updated.available } : item,
    );
    menuCacheExpiresAt = Date.now() + MENU_CACHE_TTL_MS;
  } else {
    cachedMenuItems = undefined;
    menuCacheExpiresAt = 0;
  }

  req.log.info(
    { menuItemId: updated.id, available: updated.available },
    "Menu availability updated",
  );
  res.json(UpdateMenuAvailabilityResponse.parse(updated));
});

const MenuInput = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(3).max(1000),
  price: z.number().finite().positive(),
  category: z.string().trim().min(2).max(80),
  image: z.string().url().or(z.literal("")),
  available: z.boolean().default(true),
  featured: z.boolean().default(false),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        values: z.array(z.string().trim().min(1).max(80)).min(1),
        prices: z.record(z.string(), z.number()),
      }),
    )
    .default([]),
});

function invalidateMenuCache() {
  menuCacheVersion += 1;
  menuLoadPromise = undefined;
  cachedMenuItems = undefined;
  menuCacheExpiresAt = 0;
}

function makeMenuId(name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70);
  return `${slug || "menu-item"}-${Date.now().toString(36)}`;
}

router.get(
  "/admin/menu/images/storage-check",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = resolveMenuBucketName(process.env.SUPABASE_MENU_BUCKET);
    const result = await checkStorageBucketAccess({
      supabaseUrl,
      serviceRoleKey,
      bucket,
    });

    req.log[result.ok ? "info" : "warn"](
      result,
      "Supabase Storage bucket check completed",
    );
    res
      .status(
        result.ok
          ? 200
          : result.category === "missing_configuration"
            ? 503
            : 502,
      )
      .json(result);
  },
);

router.post("/admin/menu", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = MenuInput.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Invalid menu item", details: parsed.error.issues });
    return;
  }
  const [created] = await db
    .insert(menuItemsTable)
    .values({
      id: makeMenuId(parsed.data.name),
      ...parsed.data,
    })
    .returning();
  invalidateMenuCache();
  req.log.info({ menuItemId: created.id }, "Menu item created");
  res.status(201).json(ListMenuResponse.element.parse(created));
});

router.patch("/admin/menu/:id", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = MenuInput.partial().safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Invalid menu item", details: parsed.error.issues });
    return;
  }
  const id = String(req.params.id);
  const [updated] = await db
    .update(menuItemsTable)
    .set(parsed.data)
    .where(eq(menuItemsTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }
  invalidateMenuCache();
  req.log.info({ menuItemId: id }, "Menu item updated");
  res.json(ListMenuResponse.element.parse(updated));
});

router.delete("/admin/menu/:id", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const id = String(req.params.id);
  const [deactivated] = await db
    .update(menuItemsTable)
    .set({ deleted: true })
    .where(eq(menuItemsTable.id, id))
    .returning();
  if (!deactivated) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }
  invalidateMenuCache();
  req.log.info({ menuItemId: id }, "Menu item deactivated for removal");
  res.status(204).send();
});

router.post("/admin/menu/images/upload", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = z
    .object({
      fileName: z.string().trim().min(1).max(180),
      contentType: z.enum([
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
      ]),
      dataBase64: z.string().min(1).max(7_000_000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    req.log.warn(
      {
        stage: "validation",
        status: 400,
        message: "Invalid image file metadata",
      },
      "Menu image upload rejected",
    );
    res.status(400).json({ error: "Invalid image file" });
    return;
  }
  if (
    !/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      parsed.data.dataBase64,
    )
  ) {
    req.log.warn(
      {
        stage: "validation",
        status: 400,
        message: "Invalid Base64 image data",
      },
      "Menu image upload rejected",
    );
    res.status(400).json({ error: "Invalid Base64 image data" });
    return;
  }
  const imageData = Buffer.from(parsed.data.dataBase64, "base64");
  if (imageData.length === 0 || imageData.length > MAX_MENU_IMAGE_BYTES) {
    req.log.warn(
      {
        stage: "validation",
        status: 400,
        message: "Decoded image size is outside the allowed limit",
      },
      "Menu image upload rejected",
    );
    res
      .status(400)
      .json({
        error: "Image must be greater than 0 bytes and no larger than 5 MB",
      });
    return;
  }
  const detectedType = detectMenuImageContentType(imageData);
  if (!detectedType || detectedType !== parsed.data.contentType) {
    req.log.warn(
      {
        stage: "validation",
        status: 400,
        message: "Image content does not match declared format",
      },
      "Menu image upload rejected",
    );
    res
      .status(400)
      .json({ error: "Image content does not match its declared format" });
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = resolveMenuBucketName(process.env.SUPABASE_MENU_BUCKET);
  const projectHostname = getSupabaseProjectHostname(supabaseUrl);
  const result = await uploadMenuImage(
    supabaseUrl && serviceRoleKey
      ? { supabaseUrl, serviceRoleKey, bucket }
      : null,
    parsed.data.fileName,
    parsed.data.contentType,
    imageData,
  );
  if (!result.ok) {
    req.log.error(
      {
        stage: result.stage,
        status: result.upstreamStatus ?? result.status,
        message: result.message,
        bucket,
        projectHostname,
      },
      "Menu image upload failed",
    );
    res.status(result.status).json({
      error:
        result.stage === "storage_response"
          ? result.status === 503
            ? result.message
            : "Storage rejected the image"
          : result.stage === "configuration"
            ? result.message
            : "Image storage request failed",
      ...(result.stage === "configuration" ? { configured: false } : {}),
    });
    return;
  }

  req.log.info(
    { stage: "complete", status: 201, bucket, projectHostname },
    "Menu image uploaded",
  );
  res.status(201).json({ imageUrl: result.imageUrl });
});

export default router;
