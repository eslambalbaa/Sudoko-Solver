#pragma once
#include "solver.hpp"
#include <algorithm>
#include <unordered_set>

/*
 * this function is supposed to generate a random
 * configuration to start the sudoko it works by generating a valid
 * sudoko solution using backtracking then removing cells so that what remains
 * is what the user wants so with that being said let's begin
 */
inline state solver::generate_random(int fill_cells = 38)
{
    int total_cells = ROWS * COLS;
    // just making it sane
    fill_cells = std::clamp(fill_cells, 1, total_cells);

    int empty_cells = total_cells - fill_cells;
    std::random_device rd;
    std::mt19937 gen(rd());
    std::uniform_int_distribution<int> dist_r(0, ROWS - 1);
    std::uniform_int_distribution<int> dist_c(0, COLS - 1);

    state start{};
    // after this notice that start has a valid random solution
    backtrack_solve(start, gen);

    // allocate small set of indices just to make sure we have removed enough
    // cells
    std::unordered_set<int> st;

    // now at random we pick empty_cells cells and make them zero :>
    while (st.size() < size_t(empty_cells))
    {
        int row = dist_r(gen);
        int col = dist_c(gen);
        start.board[row][col] = 0;
        st.insert(row * COLS + col);
    }

    return start;
}

template <std::uniform_random_bit_generator RNG> constexpr bool solver::backtrack_solve(state &test, RNG &gen)
{
    // all complete
    if (count_zeros(test) == 0)
        return true;

    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            // empty cell we can start playing with it
            if (test.board[r][c] == 0)
            {

                auto shuffled_domain = domain;
                std::shuffle(shuffled_domain.begin(), shuffled_domain.end(), gen);
                for (auto &element : shuffled_domain)
                {
                    test.board[r][c] = element;

                    if (test.is_valid() and backtrack_solve(test, gen))
                        return true;

                    test.board[r][c] = 0;
                }
                return false;
            }
        }
    }
    return false;
}
