<script setup lang="ts">
const features = [
  { title: "Components", description: "Over 100 accessible components built on Reka UI and Tailwind CSS.", icon: "i-lucide-blocks" },
  { title: "Theming", description: "Design tokens and color modes from one app config.", icon: "i-lucide-palette" },
  { title: "Forms", description: "Validated forms with Standard Schema support.", icon: "i-lucide-text-cursor-input" },
];
</script>

<template>
  <div>
    <UPageHero
      title="Nuxt UI starter"
      description="A plain Nuxt app using only Nuxt UI components."
      :links="[
        { label: 'Get started', to: 'https://ui.nuxt.com/docs/getting-started', target: '_blank', trailingIcon: 'i-lucide-arrow-right' },
        { label: 'GitHub', to: 'https://github.com/nuxt/ui', target: '_blank', color: 'neutral', variant: 'subtle', icon: 'i-lucide-github' },
      ]"
    />
    <UPageSection title="What's included" :features="features" />
    <UPageSection>
      <UPageCTA title="Try a form" description="Inputs, selects and switches with validation." variant="subtle">
        <UForm class="grid gap-4 sm:grid-cols-2" :state="{}">
          <UFormField label="Email" name="email"><UInput placeholder="you@example.com" class="w-full" /></UFormField>
          <UFormField label="Plan" name="plan"><USelect :items="['Hobby', 'Pro', 'Team']" placeholder="Choose a plan" class="w-full" /></UFormField>
          <USwitch label="Email me updates" />
          <UButton type="submit" label="Subscribe" />
        </UForm>
      </UPageCTA>
    </UPageSection>
  </div>
</template>
