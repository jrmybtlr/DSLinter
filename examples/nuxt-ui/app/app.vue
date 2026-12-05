<template>
  <UApp>
    <UHeader>
      <template #left>
        <NuxtLink to="/"><AppLogo class="h-6 w-auto" /></NuxtLink>
      </template>
      <template #right>
        <UColorModeButton />
        <UButton to="https://ui.nuxt.com" target="_blank" icon="i-lucide-book-open" color="neutral" variant="ghost" aria-label="Nuxt UI docs" />
      </template>
    </UHeader>
    <UMain>
      <NuxtPage />
    </UMain>
    <UFooter>
      <template #left>
        <p class="text-sm text-muted">Built with Nuxt UI</p>
      </template>
    </UFooter>
  </UApp>
</template>
