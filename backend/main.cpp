#include "definitions.hpp"
#include "solver.hpp"
#include "string"
#include <algorithm>
#include <chrono>
#include <format>
#include <iostream>
#include <vector>

enum class game_mode
{
    random_input,
    user_input
};

game_mode get_game_mod()
{
    int mode;
    std::cin >> mode;
    return game_mode(mode);
}

template <typename T> std::string format_grid(const T &grid, auto &&elem_formatter)
{
    std::string out = "[";
    for (int r = 0; r < ROWS; ++r)
    {
        out += "[";
        for (int c = 0; c < COLS; ++c)
        {
            out += elem_formatter(grid[r][c]);
            if (c + 1 < COLS)
                out += ",";
        }
        out += "]";
        if (r + 1 < ROWS)
            out += ",";
    }
    out += "]";
    return out;
}

struct solve_timings
{
    double generation_ms = 0.0;
    double validation_ms = 0.0;
    double ac3_ms = 0.0;
};

void output_json(bool solvable, const AC3_result &result, const solve_timings &timings = {})
{
    std::string trace_str;
    for (size_t s = 0; s < result.trace.size(); ++s)
    {
        const auto &step = result.trace[s];

        std::string board_json = format_grid(step.board, [](int v) { return std::format("{}", v); });

        std::string domains_json = format_grid(step.domains, [](const std::vector<int> &dom) {
            std::string d = "[";
            for (size_t k = 0; k < dom.size(); ++k)
            {
                d += std::format("{}{}", dom[k], (k + 1 < dom.size() ? "," : ""));
            }
            return d + "]";
        });

        trace_str += std::format("    {{\n"
                                 "      \"xi\": [{}, {}],\n"
                                 "      \"xj\": [{}, {}],\n"
                                 "      \"removed\": {},\n"
                                 "      \"assigned\": {},\n"
                                 "      \"board\": {},\n"
                                 "      \"domains\": {}\n"
                                 "    }}{}\n",
                                 step.xi.r, step.xi.c, step.xj.r, step.xj.c, step.removed_value, step.assigned,
                                 board_json, domains_json, (s + 1 < result.trace.size() ? "," : ""));
    }

    std::cout << std::format("{{\n"
                             "  \"solvable\": {},\n"
                             "  \"consistent\": {},\n"
                             "  \"fully_solved\": {},\n"
                             "  \"timings\": {{\n"
                             "    \"generation_ms\": {:.3f},\n"
                             "    \"validation_ms\": {:.3f},\n"
                             "    \"ac3_ms\": {:.3f}\n"
                             "  }},\n"
                             "  \"trace\": [\n{}"
                             "  ]\n"
                             "}}\n",
                             solvable, result.consistent, result.fully_solved, timings.generation_ms,
                             timings.validation_ms, timings.ac3_ms, trace_str);
}

void start_game(game_mode mode)
{
    using clock = std::chrono::steady_clock;
    using ms_duration = std::chrono::duration<double, std::milli>;

    state initial_state = {};
    solve_timings timings{};

    if (mode == game_mode::random_input)
    {
        int fill_cells;
        std::cin >> fill_cells;
        fill_cells = std::clamp(fill_cells, 1, ROWS * COLS);
        auto gen_start = clock::now();
        if (fill_cells >= 26)
        {
            constexpr int max_attempts = 250;
            constexpr double max_search_ms = 350.0;
            for (int attempt = 0; attempt < max_attempts; ++attempt)
            {
                initial_state = solver::generate_random(fill_cells);
                if (solver::solve_ac3(initial_state).fully_solved)
                    break;
                if (ms_duration(clock::now() - gen_start).count() >= max_search_ms)
                    break;
            }
        }
        else
        {
            initial_state = solver::generate_random(fill_cells);
        }
        timings.generation_ms = ms_duration(clock::now() - gen_start).count();
    }
    else
    {
        for (int r = 0; r < ROWS; ++r)
        {
            for (int c = 0; c < COLS; ++c)
            {
                std::cin >> initial_state.board[r][c];
            }
        }

        auto val_start = clock::now();
        bool solvable = solver::is_solvable(initial_state);
        timings.validation_ms = ms_duration(clock::now() - val_start).count();

        if (!solvable)
        {
            output_json(false, AC3_result{}, timings);
            return;
        }
    }

    auto ac3_start = clock::now();
    AC3_result result = solver::solve_ac3(initial_state);
    timings.ac3_ms = ms_duration(clock::now() - ac3_start).count();

    output_json(true, result, timings);
}

int main()
{
    game_mode mode = get_game_mod();
    start_game(mode);
}
