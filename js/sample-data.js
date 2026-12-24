(function (global) {
  'use strict';

  const RecipeForge = (global.RecipeForge = global.RecipeForge || {});

  const SAMPLE_RECIPES = [
    {
      id: 'sample_salmon_soup',
      title: 'Creamy Finnish Salmon Soup (Lohikeitto)',
      description: 'Silky Nordic salmon soup with tender potatoes, sweet leeks, cream, and plenty of fresh dill.',
      category: 'soup',
      difficulty: 'easy',
      prepTimeMin: 15,
      cookTimeMin: 25,
      servings: 4,
      ovenTemp: '',
      ingredients: [
        '500 g fresh salmon fillet, skinless and cubed',
        '600 g potatoes, peeled and diced',
        '1 leek, thinly sliced and washed',
        '1 tbsp butter',
        '1 l fish or vegetable stock',
        '8 allspice berries',
        '2 bay leaves',
        '2 dl heavy cream',
        '1 large bunch fresh dill, chopped',
        '1 tsp salt',
        '1/2 tsp white pepper'
      ],
      steps: [
        'Melt the butter in a large pot over medium heat. Gently sauté the sliced leek for 4 minutes until soft without browning.',
        'Add the diced potatoes, stock, allspice berries, and bay leaves. Bring to a boil, then simmer covered for 12 minutes until the potatoes are almost tender.',
        'Lower the heat to gentle simmer and add the cubed salmon. Cook for 5 minutes until the fish turns opaque and flakes easily.',
        'Pour in the heavy cream and warm through for 2 minutes without boiling vigorously.',
        'Remove from heat, stir in the chopped fresh dill, salt, and white pepper. Serve hot with buttered rye bread.'
      ],
      tags: ['nordic', 'fish', 'comfort', 'gluten-free'],
      notes: 'Tastes even better the next day after the dill and allspice infuse overnight. A squeeze of lemon right before serving brightens the broth.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: true,
      timesCooked: 3
    },
    {
      id: 'sample_korvapuusti',
      title: 'Cardamom Cinnamon Rolls (Korvapuustit)',
      description: 'Soft, fragrant Finnish cinnamon buns spiced with freshly crushed cardamom and topped with pearl sugar.',
      category: 'baking',
      difficulty: 'medium',
      prepTimeMin: 35,
      cookTimeMin: 14,
      servings: 16,
      ovenTemp: '200 °C',
      ingredients: [
        '2.5 dl warm milk',
        '25 g fresh yeast (or 7 g dry yeast)',
        '1 dl sugar',
        '1 tbsp freshly crushed cardamom',
        '1 tsp salt',
        '1 egg',
        '7 dl all-purpose flour',
        '100 g softened butter',
        '75 g butter, melted (for filling)',
        '1 dl brown sugar',
        '2 tbsp ground cinnamon',
        '1 egg, beaten (for egg wash)',
        '3 tbsp pearl sugar'
      ],
      steps: [
        'Dissolve the yeast in warm milk. Whisk in the sugar, cardamom, salt, and egg.',
        'Gradually add most of the flour and knead for 8 minutes until smooth. Knead in the softened butter until the dough pulls cleanly from the bowl.',
        'Cover with a damp towel and let rise in a warm spot for 45 minutes until doubled in size.',
        'Roll the dough into a large rectangle about 30 × 50 cm. Brush with melted butter and sprinkle evenly with brown sugar and cinnamon.',
        'Roll up tightly from the long edge and slice into slanted wedges. Press the narrow top of each wedge down with your thumb to create the classic ear shape.',
        'Place on parchment-lined baking sheets and proof for 30 minutes. Preheat the oven to 200 °C.',
        'Brush gently with beaten egg and scatter pearl sugar on top. Bake for 12 minutes until deeply golden brown.'
      ],
      tags: ['finnish', 'baking', 'sweet', 'fika'],
      notes: 'Use freshly ground cardamom seeds instead of pre-ground powder for authentic bakery aroma.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: true,
      timesCooked: 2
    },
    {
      id: 'sample_garlic_pasta',
      title: 'Garlic Butter Parmesan Pasta',
      description: 'Fast 20-minute weeknight pasta coated in glossy garlic herb butter, pasta water, and aged parmesan.',
      category: 'pasta',
      difficulty: 'easy',
      prepTimeMin: 5,
      cookTimeMin: 15,
      servings: 4,
      ovenTemp: '',
      ingredients: [
        '400 g spaghetti or tagliatelle',
        '4 tbsp unsalted butter',
        '4 cloves garlic, finely minced',
        '1/4 tsp chili flakes',
        '100 g parmesan cheese, finely grated',
        '1/2 tsp salt',
        '1/2 tsp freshly cracked black pepper',
        '1/2 cup chopped fresh parsley',
        '2 tbsp lemon juice'
      ],
      steps: [
        'Bring a large pot of generously salted water to a boil. Cook the pasta for 9 minutes until al dente, then scoop out 1 cup of starchy pasta water before draining.',
        'In a wide skillet over medium-low heat, melt the butter and cook the minced garlic and chili flakes for 2 minutes until fragrant and pale golden.',
        'Add the drained pasta and half of the reserved pasta water to the skillet. Toss vigorously for 2 minutes.',
        'Take off the heat and shower in the grated parmesan, tossing constantly until a silky sauce coats every strand. Add extra splashes of pasta water as needed.',
        'Finish with fresh lemon juice, chopped parsley, and plenty of cracked black pepper.'
      ],
      tags: ['weeknight', 'quick', 'vegetarian'],
      notes: 'Add pan-seared shrimp, roasted cherry tomatoes, or wilted baby spinach to turn it into a fuller dinner.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: false,
      timesCooked: 1
    },
    {
      id: 'sample_lemon_chicken',
      title: 'Crispy Lemon Herb Sheet-Pan Chicken',
      description: 'Juicy roasted chicken thighs with caramelized potatoes, garlic, rosemary, and charred lemon slices.',
      category: 'main',
      difficulty: 'easy',
      prepTimeMin: 12,
      cookTimeMin: 38,
      servings: 4,
      ovenTemp: '210 °C',
      ingredients: [
        '800 g bone-in skin-on chicken thighs',
        '700 g baby potatoes, halved',
        '1 large red onion, cut into wedges',
        '1 lemon, thinly sliced',
        '3 tbsp olive oil',
        '4 cloves garlic, smashed',
        '1 tbsp fresh rosemary or thyme',
        '1 tsp paprika',
        '1 1/2 tsp salt',
        '1/2 tsp black pepper'
      ],
      steps: [
        'Preheat the oven to 210 °C. Toss the halved potatoes, red onion wedges, smashed garlic, and lemon slices on a large baking sheet with half the olive oil, salt, and herbs.',
        'Pat the chicken thighs completely dry with paper towels for crisp skin. Rub with the remaining olive oil, paprika, salt, and black pepper.',
        'Nestle the chicken thighs skin-side up among the potatoes.',
        'Roast for 35 minutes until the chicken skin is deep golden brown and the internal temperature reaches 75 °C.',
        'Rest for 5 minutes before serving, spooning the garlicky pan juices over everything.'
      ],
      tags: ['dinner', 'sheet-pan', 'gluten-free'],
      notes: 'For extra crisp skin, broil for the final 2 minutes while watching closely.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: false,
      timesCooked: 0
    },
    {
      id: 'sample_oat_pancakes',
      title: 'Fluffy Banana Oat Pancakes',
      description: 'Wholesome blender pancakes sweetened naturally with ripe bananas and ready in under 15 minutes.',
      category: 'breakfast',
      difficulty: 'easy',
      prepTimeMin: 5,
      cookTimeMin: 10,
      servings: 2,
      ovenTemp: '',
      ingredients: [
        '2 ripe bananas',
        '2 eggs',
        '1 1/2 dl rolled oats',
        '1/2 dl milk',
        '1 tsp baking powder',
        '1/2 tsp ground cinnamon',
        '1 pinch salt',
        '1 tbsp butter or coconut oil for cooking'
      ],
      steps: [
        'Combine bananas, eggs, rolled oats, milk, baking powder, cinnamon, and salt in a blender. Blend for 30 seconds until smooth and thick.',
        'Let the batter rest for 3 minutes so the oats absorb liquid and thicken.',
        'Heat a nonstick skillet over medium-low heat and grease lightly with butter. Pour small 1/2 dl rounds of batter.',
        'Cook for 2 minutes until tiny bubbles form on top and the edges look set. Flip gently and cook for 1 minute more until golden.',
        'Serve warm with berries, Greek yogurt, and a drizzle of maple syrup or honey.'
      ],
      tags: ['healthy', 'quick', 'breakfast', 'vegetarian'],
      notes: 'Add a handful of blueberries or dark chocolate chips right after pouring each pancake.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: false,
      timesCooked: 4
    },
    {
      id: 'sample_tomato_soup',
      title: 'Roasted Tomato & Basil Soup',
      description: 'Deeply savory oven-roasted tomatoes blended with sweet caramelized garlic and fresh basil.',
      category: 'soup',
      difficulty: 'easy',
      prepTimeMin: 10,
      cookTimeMin: 40,
      servings: 4,
      ovenTemp: '200 °C',
      ingredients: [
        '1 kg ripe plum tomatoes, halved',
        '1 yellow onion, quartered',
        '5 cloves garlic, peeled',
        '3 tbsp olive oil',
        '1 tsp salt',
        '1/2 tsp black pepper',
        '5 dl vegetable broth',
        '1 large handful fresh basil leaves',
        '1 dl cream or coconut milk (optional)'
      ],
      steps: [
        'Preheat the oven to 200 °C. Arrange halved tomatoes, onion quarters, and garlic cloves on a lined baking sheet.',
        'Drizzle generously with olive oil and season with salt and black pepper. Roast for 30 minutes until lightly charred and syrupy.',
        'Transfer the roasted vegetables and all pan juices into a pot. Pour in the vegetable broth and add the fresh basil leaves.',
        'Simmer for 8 minutes, then blend until completely velvety smooth with an immersion blender.',
        'Swirl in cream if desired, adjust seasoning, and serve alongside grilled cheese toast.'
      ],
      tags: ['vegetarian', 'comfort', 'make-ahead'],
      notes: 'Freezes beautifully in individual portions for up to 3 months.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: false,
      timesCooked: 1
    },
    {
      id: 'sample_teriyaki_tofu',
      title: 'Quick Teriyaki Veggie & Tofu Bowl',
      description: 'Sticky ginger-garlic glazed crispy tofu piled over warm rice with broccoli and sesame seeds.',
      category: 'main',
      difficulty: 'medium',
      prepTimeMin: 15,
      cookTimeMin: 20,
      servings: 4,
      ovenTemp: '',
      ingredients: [
        '400 g firm tofu, pressed and cubed',
        '2 tbsp cornstarch',
        '2 tbsp neutral oil',
        '1 head broccoli, cut into florets',
        '2 carrots, thinly sliced',
        '4 tbsp soy sauce',
        '2 tbsp honey or maple syrup',
        '1 tbsp rice vinegar',
        '1 tbsp grated fresh ginger',
        '2 cloves garlic, minced',
        '1 tsp sesame oil',
        '1 tbsp toasted sesame seeds'
      ],
      steps: [
        'Whisk together soy sauce, honey, rice vinegar, grated ginger, minced garlic, sesame oil, and 3 tbsp water in a small bowl to make the glaze.',
        'Toss the pressed tofu cubes with cornstarch and a pinch of salt until lightly coated.',
        'Heat the neutral oil in a large skillet over medium-high heat. Pan-fry the tofu for 8 minutes, turning occasionally until crisp on all sides. Transfer to a plate.',
        'In the same skillet, stir-fry the broccoli and sliced carrots with 2 tbsp water for 5 minutes until vibrant and tender-crisp.',
        'Return the tofu to the pan and pour in the teriyaki sauce. Bubble for 2 minutes until glossy and thickened. Serve over warm rice and top with sesame seeds.'
      ],
      tags: ['vegan', 'asian', 'weeknight'],
      notes: 'Swap tofu for sliced chicken breast or salmon bites if preferred.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: false,
      timesCooked: 0
    },
    {
      id: 'sample_berry_crumble',
      title: 'Warm Berry Oat Crumble',
      description: 'Bubbling sweet-tart berries baked under a crisp, buttery cinnamon oat topping.',
      category: 'baking',
      difficulty: 'easy',
      prepTimeMin: 10,
      cookTimeMin: 30,
      servings: 6,
      ovenTemp: '190 °C',
      ingredients: [
        '500 g mixed berries (blueberries, raspberries, or lingonberries)',
        '2 tbsp sugar',
        '1 tbsp cornstarch',
        '1 tbsp lemon juice',
        '2 dl rolled oats',
        '1 dl all-purpose flour',
        '1 dl brown sugar',
        '1 tsp cinnamon',
        '1 pinch salt',
        '100 g cold butter, cubed'
      ],
      steps: [
        'Preheat the oven to 190 °C and lightly butter a medium baking dish.',
        'Toss the mixed berries with sugar, cornstarch, and lemon juice, then spread evenly in the dish.',
        'In a bowl, mix the oats, flour, brown sugar, cinnamon, and salt. Rub in the cold cubed butter with your fingertips until chunky crumbs form.',
        'Scatter the crumble topping evenly over the berries.',
        'Bake for 28 minutes until the topping is crisp and golden and the berries bubble around the edges. Let cool for 10 minutes before serving with vanilla ice cream.'
      ],
      tags: ['dessert', 'easy', 'berries'],
      notes: 'Works straight from frozen berries — just add 5 extra minutes to the baking time.',
      source: 'SaffronNote Starter',
      imageDataUrl: '',
      favorite: true,
      timesCooked: 2
    }
  ];

  function getSampleRecipes() {
    const now = Date.now();
    return SAMPLE_RECIPES.map((r, i) => Object.assign({}, r, {
      ingredients: r.ingredients.slice(),
      steps: r.steps.slice(),
      tags: r.tags.slice(),
      lastCookedAt: r.timesCooked > 0 ? now - (i + 1) * 86400000 : null,
      createdAt: now - (SAMPLE_RECIPES.length - i) * 3600000,
      updatedAt: now - (SAMPLE_RECIPES.length - i) * 3600000
    }));
  }

  RecipeForge.SampleData = {
    getSampleRecipes
  };
})(window);
