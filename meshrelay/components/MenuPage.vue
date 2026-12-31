<template>
    <TablerModal
        v-if='phone'
        v-model:height='height'
        size='xl'
        swipeable
        :min-height='0.5'
        @close='router.push("/")'
    >
        <div class='mr-page-sheet w-100 d-flex flex-column overflow-hidden'>
            <div
                class='modal-header d-flex align-items-center py-2 px-2 flex-shrink-0'
                data-modal-swipe
            >
                <TablerIconButton
                    v-if='hasBack'
                    title='Back'
                    @click='goBack'
                >
                    <IconCircleArrowLeft
                        :size='28'
                        stroke='1'
                    />
                </TablerIconButton>
                <div
                    class='modal-title flex-grow-1 px-1'
                    v-text='name'
                />
                <TablerIconButton
                    title='Close Menu'
                    @click='router.push("/")'
                >
                    <IconCircleX
                        :size='28'
                        stroke='1'
                    />
                </TablerIconButton>
            </div>
            <div class='d-flex flex-column flex-grow-1 px-2 overflow-x-hidden overflow-y-auto'>
                <slot />
                <div class='mr-page-end flex-shrink-0' />
            </div>
        </div>
    </TablerModal>
    <div
        v-else
        class='w-100 h-100 d-flex flex-column overflow-hidden'
    >
        <div class='col-12 cloudtak-header flex-shrink-0 border-bottom'>
            <div class='card-header d-flex align-items-center py-2 px-0 mx-2'>
                <TablerIconButton
                    v-if='hasBack'
                    title='Back'
                    @click='goBack'
                >
                    <IconCircleArrowLeft
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <div class='mr-page-head d-flex align-items-center user-select-none px-2'>
                    <div
                        class='strong text-break'
                        v-text='name'
                    />
                </div>
            </div>
        </div>
        <div class='d-flex flex-column flex-grow-1 px-2 overflow-x-hidden overflow-y-auto'>
            <slot />
            <div class='mr-page-end flex-shrink-0' />
        </div>
    </div>
</template>

<script lang='ts'>
import { ref } from 'vue';

/** The part of the screen the person dragged it to; kept between pages */
const height = ref(1);
</script>

<script setup lang='ts'>
// The frame of a menu page. CloudTAK's own is not for plugins loaded at run
// time, so this one looks and works like it.
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { TablerIconButton, TablerModal } from '@tak-ps/vue-tabler';
import { IconCircleArrowLeft, IconCircleX } from '@tabler/icons-vue';
import { isPhoneLayout } from '../lib/cloudtak.ts';

defineProps<{ name: string }>();

const router = useRouter();
const phone = computed(isPhoneLayout);

/** The page before this one, as the router notes it in the browser's history */
const before = String((window.history.state as { back?: unknown } | null)?.back ?? '');
const hasBack = before !== '' && before !== '/';

function goBack(): void {
    if (before.startsWith('/login')) void router.push('/');
    else router.back();
}
</script>
